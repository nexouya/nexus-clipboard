//! The capture pipeline.
//!
//! A clipboard event flows through here: read → dedupe-hash → policy checks →
//! classify → encrypt if sensitive → store blob → persist → notify the UI.
//!
//! Check policy before reading the payload and classify before deduplication:
//! a previous masked-only capture may now be recoverable after vault unlock.
//! Only non-sensitive text may ever enter the plaintext blob store.

use crate::app::state::AppState;
use crate::config::Settings;
use crate::domain::classify;
use crate::domain::{Item, Kind, NewItem, Snapshot};
use crate::error::{Error, Result};
use crate::infra::clipboard::reader;
use crate::infra::db::items;
use crate::infra::{crypto, platform};
use crate::util;

/// Text longer than this moves to the blob store instead of living in the row.
/// Keeping huge payloads out of the table is what keeps list queries fast.
const INLINE_TEXT_LIMIT: usize = 256 * 1024;

/// Longest edge of the thumbnail generated for image items.
const THUMB_EDGE: u32 = 220;

/// Outcome of handling one clipboard event.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Outcome {
    /// A new item was stored.
    Stored(i64),
    /// The content already existed and was moved to the top.
    Duplicate(i64),
    /// Deliberately not captured (paused, ignored app, oversized, empty).
    Skipped(SkipReason),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum SkipReason {
    CaptureDisabled,
    IgnoredApp,
    TooLarge,
    EmptyOrUnsupported,
    KindDisabled,
}

impl SkipReason {
    pub fn as_str(self) -> &'static str {
        match self {
            SkipReason::CaptureDisabled => "capture_disabled",
            SkipReason::IgnoredApp => "ignored_app",
            SkipReason::TooLarge => "too_large",
            SkipReason::EmptyOrUnsupported => "empty_or_unsupported",
            SkipReason::KindDisabled => "kind_disabled",
        }
    }
}

/// Handle a single clipboard change.
pub fn capture(state: &AppState) -> Result<Outcome> {
    let settings = state.settings();

    if !settings.capture_enabled {
        return Ok(Outcome::Skipped(SkipReason::CaptureDisabled));
    }

    // Attribute the capture before touching the clipboard: reading it can take
    // a few milliseconds, by which time focus may have moved.
    #[cfg(windows)]
    let sequence = platform::sequence_number();
    let window = platform::foreground_window();
    #[cfg(windows)]
    let window = {
        if platform::windows::excludes_monitoring() {
            return Ok(Outcome::Skipped(SkipReason::IgnoredApp));
        }
        let owner = platform::windows::clipboard_owner_app();
        if settings.respect_ignore_list && window.app.as_deref().is_some_and(|a| state.is_ignored_app(a)) {
            return Ok(Outcome::Skipped(SkipReason::IgnoredApp));
        }
        match owner {
            Some(app) if Some(&app) != window.app.as_ref() => {
                platform::WindowInfo { app: Some(app), ..Default::default() }
            }
            _ => window,
        }
    };

    if settings.respect_ignore_list {
        if let Some(app) = window.app.as_deref() {
            if state.is_ignored_app(app) {
                tracing::debug!(app, "skipping capture from an ignored application");
                return Ok(Outcome::Skipped(SkipReason::IgnoredApp));
            }
        }
    }

    let Some(snapshot) = reader::read_snapshot()? else {
        return Ok(Outcome::Skipped(SkipReason::EmptyOrUnsupported));
    };

    // If another owner replaced the clipboard mid-read, the next event will
    // run policy again. Never combine flavours from two different copies.
    #[cfg(windows)]
    if sequence != platform::sequence_number() {
        return Ok(Outcome::Skipped(SkipReason::EmptyOrUnsupported));
    }
    persist_snapshot(state, &settings, window, snapshot)
}

fn persist_snapshot(
    state: &AppState,
    settings: &Settings,
    window: platform::WindowInfo,
    snapshot: Snapshot,
) -> Result<Outcome> {
    if snapshot.is_empty() {
        return Ok(Outcome::Skipped(SkipReason::EmptyOrUnsupported));
    }

    match &snapshot {
        Snapshot::Image { .. } if !settings.capture_images => {
            return Ok(Outcome::Skipped(SkipReason::KindDisabled));
        }
        Snapshot::Files(_) if !settings.capture_files => {
            return Ok(Outcome::Skipped(SkipReason::KindDisabled));
        }
        _ => {}
    }

    // Include rich text and trailing whitespace. The canonical dedupe key
    // intentionally omits both and is not an accurate payload-size limit.
    let bytes = match &snapshot {
        Snapshot::Text { text, html } => text.len().saturating_add(html.as_ref().map_or(0, String::len)),
        Snapshot::Image { png, .. } => png.len(),
        Snapshot::Files(paths) => paths.iter().fold(0usize, |n, p| n.saturating_add(p.len()).saturating_add(1)),
    };
    if bytes > settings.max_capture_bytes {
        tracing::info!(bytes, "capture exceeds the size limit");
        return Ok(Outcome::Skipped(SkipReason::TooLarge));
    }

    let hash = util::hash_bytes(&snapshot.hash_material());
    let mut item = classify::classify(&snapshot, hash);
    let now = util::now_ms();

    // Reuse existing ciphertext, but never let a masked-only row block the
    // next capture after unlock or a plaintext duplicate prevent encryption.
    {
        let conn = state.conn()?;
        if let Some(id) = reusable_id(&conn, &item)? {
            items::touch(&conn, id, "copy", now)?;
            return Ok(Outcome::Duplicate(id));
        }
    }

    item.source_app = window.app;
    if !item.sensitive {
        item.source_title = window.title.filter(|title| classify::detect_secret(title).is_none());
    }
    if let Snapshot::Image { png, .. } = &snapshot {
        item.blob = Some(state.blobs.put(png)?);
        item.meta.thumb = reader::thumbnail(png, THUMB_EDGE);
    }
    let conn = state.conn()?;
    let _guard = item.sensitive.then(|| state.vault_operation());
    let cipher = prepare_payload(state, settings, &mut item, true)?;
    let captured = items::insert(&conn, &item, cipher.as_deref(), now)?;

    Ok(match captured {
        items::Captured::Inserted(id) => Outcome::Stored(id),
        items::Captured::Deduped(id) => Outcome::Duplicate(id),
    })
}

fn reusable_id(conn: &rusqlite::Connection, item: &NewItem) -> Result<Option<i64>> {
    use rusqlite::OptionalExtension;
    Ok(conn
        .query_row(
            "SELECT id FROM items WHERE hash = ?1 AND deleted_at IS NULL
             AND (encrypted = 1 OR (?2 = 0 AND sensitive = 0))",
            rusqlite::params![item.hash, item.sensitive],
            |r| r.get(0),
        )
        .optional()?)
}

/// Both edits and new captures pass through this policy. A locked capture
/// keeps only a masked row; an explicit edit must never silently discard text.
fn prepare_payload(
    state: &AppState,
    settings: &Settings,
    item: &mut NewItem,
    allow_masked_only: bool,
) -> Result<Option<Vec<u8>>> {
    if item.sensitive {
        item.blob = None;
        item.source_title = None;
        item.meta.html = None;
        item.meta.summary = None;
        if settings.encrypt_secrets {
            let body = item.body.take().ok_or(Error::NotFound)?;
            return match state.vault_key() {
                Some(key) => Ok(Some(crypto::encrypt_str(&key, &body)?)),
                None if allow_masked_only => Ok(None),
                None => Err(Error::VaultLocked),
            };
        }
    } else if let Some(body) = item.body.as_deref() {
        if body.len() > INLINE_TEXT_LIMIT {
            item.blob = Some(state.blobs.put(body.as_bytes())?);
            item.body = None;
        }
    }
    Ok(None)
}

/// An edit replaces the payload, not the item: preserve its id, tags, pins
/// and collections, but discard stale rich markup, summaries and dedupe keys.
pub fn edit_text(state: &AppState, id: i64, body: String) -> Result<Item> {
    let settings = state.settings();
    if body.trim().is_empty() || body.len() > settings.max_capture_bytes {
        return Err(Error::invalid("text is empty or exceeds the capture limit"));
    }
    let conn = state.conn()?;
    let existing = items::get(&conn, id)?;
    if existing.sensitive || existing.encrypted || matches!(existing.kind, Kind::Image | Kind::Files) {
        return Err(Error::invalid("only unprotected text can be edited"));
    }
    let snapshot = Snapshot::Text { text: body, html: None };
    let hash = util::hash_bytes(&snapshot.hash_material());
    let mut item = classify::classify(&snapshot, hash);
    let _guard = item.sensitive.then(|| state.vault_operation());
    let cipher = prepare_payload(state, &settings, &mut item, false)?;
    items::replace_text(&conn, id, &item, cipher.as_deref(), util::now_ms())?;
    let mut updated = items::get(&conn, id)?;
    if updated.sensitive {
        updated.body = None;
    }
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_state(test: impl FnOnce(&AppState)) {
        let dir = std::env::temp_dir().join(format!("nexus-capture-{}", uuid::Uuid::new_v4()));
        let state = AppState::new(dir.clone()).unwrap();
        test(&state);
        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    fn store_text(state: &AppState, text: &str, html: Option<&str>) -> Outcome {
        let window = platform::WindowInfo {
            app: Some("test".into()),
            title: Some("sample private window".into()),
            ..Default::default()
        };
        let snapshot = Snapshot::Text { text: text.into(), html: html.map(str::to_owned) };
        persist_snapshot(state, &state.settings(), window, snapshot).unwrap()
    }

    #[test]
    fn large_sensitive_payloads_never_reach_plaintext_blobs_or_fts() {
        with_state(|state| {
            let text = format!("{}\npassword=syntheticmarker", "متن ".repeat(INLINE_TEXT_LIMIT / 5));
            let Outcome::Stored(id) = store_text(state, &text, Some("<b>syntheticmarker</b>"))
                else { panic!("expected new capture") };
            let conn = state.conn().unwrap();
            let item = items::get(&conn, id).unwrap();
            assert!(item.sensitive && item.encrypted);
            assert!(item.blob.is_none() && item.body.is_none());
            assert!(item.source_title.is_none() && item.meta.html.is_none());
            assert!(!state.blobs.exists(&util::hash_bytes(text.as_bytes())));
            assert_eq!(state.decrypt(&items::cipher_of(&conn, id).unwrap()).unwrap(), text);
            let hits = items::list(&conn, &crate::domain::Query {
                text: "syntheticmarker".into(), ..Default::default()
            }).unwrap();
            assert!(hits.items.is_empty());
        });
    }

    #[test]
    fn a_locked_capture_can_be_recovered_by_copying_again_after_unlock() {
        with_state(|state| {
            let key = state.vault_key().unwrap();
            state.set_vault_key(None);
            let text = "password=syntheticmarker";
            let Outcome::Stored(id) = store_text(state, text, Some(text))
                else { panic!("expected masked capture") };
            let conn = state.conn().unwrap();
            let item = items::get(&conn, id).unwrap();
            assert!(item.sensitive && !item.encrypted);
            assert!(item.body.is_none() && item.blob.is_none() && item.meta.html.is_none());
            state.set_vault_key(Some(key));
            assert_eq!(store_text(state, text, None), Outcome::Duplicate(id));
            assert_eq!(state.decrypt(&items::cipher_of(&conn, id).unwrap()).unwrap(), text);
        });
    }

    #[test]
    fn edit_reclassifies_rehashes_and_encrypts_without_destroying_a_locked_edit() {
        with_state(|state| {
            let Outcome::Stored(id) = store_text(state, "ordinary", Some("<b>ordinary</b>"))
                else { panic!("expected capture") };
            let key = state.vault_key().unwrap();
            state.set_vault_key(None);
            let secret = "secret=syntheticmarker";
            assert!(matches!(edit_text(state, id, secret.into()), Err(Error::VaultLocked)));
            let conn = state.conn().unwrap();
            assert_eq!(items::get(&conn, id).unwrap().body.as_deref(), Some("ordinary"));
            state.set_vault_key(Some(key));
            let edited = edit_text(state, id, secret.into()).unwrap();
            assert!(edited.sensitive && edited.encrypted && edited.body.is_none());
            assert!(edited.meta.html.is_none() && edited.source_title.is_none());
            assert_eq!(store_text(state, secret, None), Outcome::Duplicate(id));
            assert!(matches!(store_text(state, "ordinary", None), Outcome::Stored(_)));
        });
    }

    #[test]
    fn capture_size_includes_trailing_whitespace_and_rich_flavour() {
        with_state(|state| {
            state.update_settings(|s| s.max_capture_bytes = 10).unwrap();
            let too_large = Outcome::Skipped(SkipReason::TooLarge);
            assert_eq!(store_text(state, "a          ", None), too_large);
            assert_eq!(store_text(state, "a", Some("0123456789")), too_large);
        });
    }

    #[test]
    fn skip_reasons_have_stable_names() {
        assert_eq!(SkipReason::IgnoredApp.as_str(), "ignored_app");
    }
}
