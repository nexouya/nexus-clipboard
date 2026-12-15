//! Backup, restore, export and import.
//!
//! Two distinct formats, because they serve different needs:
//! - **Backup** (`.nxbak`) is a zip holding a consistent SQLite snapshot plus
//!   every referenced blob. It restores the app to an exact prior state.
//! - **Export** (`.json`) is a readable, portable dump of the history, meant
//!   for moving to another tool or keeping an archive you can grep.
//!
//! A full backup contains the database and its encrypted vault metadata; treat
//! it as private history. JSON export includes sensitive entries only on opt-in.

use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;

use crate::app::state::AppState;
use crate::domain::{Item, Query, SmartFilter};
use crate::error::{Error, Result};
use crate::infra::db::items;
use crate::util;

const EXPORT_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportFile {
    pub version: u32,
    pub app: String,
    pub exported_at: i64,
    pub count: usize,
    pub items: Vec<ExportItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportItem {
    pub kind: String,
    pub preview: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_app: Option<String>,
    pub pinned: bool,
    pub favorite: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct ExportOptions {
    /// Include items flagged sensitive. Requires an unlocked vault.
    pub include_secrets: bool,
    /// Include binary payloads (images) as base64. Makes files much larger.
    pub include_blobs: bool,
    /// Only export pinned and favourited items.
    pub only_starred: bool,
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self { include_secrets: false, include_blobs: false, only_starred: false }
    }
}

#[derive(Debug, Default, Clone, Serialize)]
pub struct ImportReport {
    pub read: usize,
    pub imported: usize,
    pub duplicates: usize,
    pub skipped: usize,
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/// Write a JSON export to `path`.
pub fn export_json(state: &AppState, path: &Path, options: ExportOptions) -> Result<usize> {
    if options.include_secrets && !state.is_vault_unlocked() {
        return Err(Error::VaultLocked);
    }
    let conn = state.conn()?;

    let filter = if options.only_starred { SmartFilter::Favorites } else { SmartFilter::All };
    let mut query = Query { filter, limit: Query::MAX_LIMIT, ..Default::default() };

    let mut exported = Vec::new();

    // Page through the whole history rather than loading it at once: an export
    // of a million rows must not need a million rows of RAM.
    loop {
        let page = items::list(&conn, &query)?;
        if page.items.is_empty() {
            break;
        }

        for item in &page.items {
            if (item.sensitive || item.encrypted) && !options.include_secrets {
                continue;
            }
            match to_export_item(state, &conn, item, options) {
                Ok(entry) => exported.push(entry),
                Err(e) => tracing::warn!(id = item.id, ?e, "skipping an item during export"),
            }
        }

        match page.next {
            Some(cursor) => query.cursor = Some(cursor),
            None => break,
        }
    }

    let file = ExportFile {
        version: EXPORT_VERSION,
        app: "nexus-clipboard".into(),
        exported_at: util::now_ms(),
        count: exported.len(),
        items: exported,
    };

    let json = serde_json::to_string_pretty(&file)?;
    write_atomic(path, json.as_bytes())?;

    Ok(file.count)
}

fn to_export_item(
    state: &AppState,
    conn: &rusqlite::Connection,
    item: &Item,
    options: ExportOptions,
) -> Result<ExportItem> {
    let body = if item.encrypted {
        if !options.include_secrets {
            None
        } else {
            let cipher = items::cipher_of(conn, item.id)?;
            Some(state.decrypt(&cipher)?)
        }
    } else if let Some(key) = &item.blob {
        if item.kind.is_binary() {
            if options.include_blobs {
                use base64::Engine;
                let bytes = state.blobs.get(key)?;
                Some(base64::engine::general_purpose::STANDARD.encode(bytes))
            } else {
                None
            }
        } else {
            // Oversized text lives in the blob store too, and is plain UTF-8.
            let bytes = state.blobs.get(key)?;
            Some(String::from_utf8_lossy(&bytes).to_string())
        }
    } else {
        // The list query omits `body`; fetch it now.
        items::get(conn, item.id)?.body
    };

    Ok(ExportItem {
        kind: item.kind.as_str().to_string(),
        preview: item.preview.clone(),
        body,
        tags: item.tags.iter().map(|t| t.name.clone()).collect(),
        source_app: item.source_app.clone(),
        pinned: item.pinned,
        favorite: item.favorite,
        created_at: item.created_at,
    })
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/// Import a JSON export. Existing content is deduplicated by hash, so importing
/// the same file twice is harmless.
pub fn import_json(state: &AppState, path: &Path) -> Result<ImportReport> {
    let raw = std::fs::read_to_string(path)?;
    let file: ExportFile = serde_json::from_str(&raw)
        .map_err(|e| Error::invalid(format!("not a valid Nexus export: {e}")))?;

    if file.version > EXPORT_VERSION {
        return Err(Error::invalid(format!(
            "export format v{} is newer than this build supports (v{EXPORT_VERSION})",
            file.version
        )));
    }

    let mut report = ImportReport { read: file.items.len(), ..Default::default() };
    let mut conn = state.conn()?;
    let _guard = state.vault_operation();
    let tx = conn.transaction()?;

    for entry in &file.items {
        let Some(body) = entry.body.as_deref().filter(|b| !b.is_empty()) else {
            report.skipped += 1;
            continue;
        };

        let snapshot = crate::domain::Snapshot::Text { text: body.to_string(), html: None };
        let hash = util::hash_bytes(&snapshot.hash_material());
        let mut item = crate::domain::classify::classify(&snapshot, hash);
        item.source_app = entry.source_app.clone();

        // Imported secrets need the vault; without it, skip rather than store
        // a credential in the clear.
        let cipher = if item.sensitive && state.settings().encrypt_secrets {
            match state.vault_key() {
                Some(key) => {
                    let blob = crate::infra::crypto::encrypt_str(&key, body)?;
                    item.body = None;
                    Some(blob)
                }
                None => {
                    report.skipped += 1;
                    continue;
                }
            }
        } else {
            None
        };

        // Preserve the original capture time so imported history lands in the
        // right place on the timeline.
        let at = if entry.created_at > 0 { entry.created_at } else { util::now_ms() };

        match items::insert(&tx, &item, cipher.as_deref(), at)? {
            items::Captured::Inserted(id) => {
                report.imported += 1;
                if entry.pinned {
                    items::set_pinned(&tx, id, true)?;
                }
                if entry.favorite {
                    items::set_favorite(&tx, id, true)?;
                }
                for tag_name in &entry.tags {
                    let tag = crate::infra::db::meta::upsert_tag(&tx, tag_name, "#6366f1", at)?;
                    crate::infra::db::meta::tag_items(&tx, &[id], tag.id)?;
                }
            }
            items::Captured::Deduped(_) => report.duplicates += 1,
        }
    }

    tx.commit()?;
    Ok(report)
}

// ---------------------------------------------------------------------------
// Backup / restore
// ---------------------------------------------------------------------------

/// Write a full backup archive. Uses SQLite's online backup API so the snapshot
/// is consistent even while the watcher is writing.
pub fn backup(state: &AppState, path: &Path) -> Result<u64> {
    let source = state.conn()?;
    snapshot_zip(&source, &state.blobs, &state.data_dir, path)
}

fn snapshot_zip(
    source: &rusqlite::Connection,
    blobs: &crate::infra::blob::BlobStore,
    data_dir: &Path,
    path: &Path,
) -> Result<u64> {
    let staging = data_dir.join(format!("backup-stage-{}.db", uuid::Uuid::new_v4()));
    let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let pending = parent.join(format!(".nexus-backup-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| -> Result<u64> {
        {
            let mut dest = rusqlite::Connection::open(&staging)?;
            let backup = rusqlite::backup::Backup::new(source, &mut dest)?;
            backup.run_to_completion(64, std::time::Duration::from_millis(50), None)?;
        }
        write_backup_zip(&staging, blobs, &pending)?;
        let size = std::fs::metadata(&pending)?.len();
        std::fs::rename(&pending, path)?;
        Ok(size)
    })();
    let _ = std::fs::remove_file(&staging);
    if result.is_err() {
        let _ = std::fs::remove_file(&pending);
    }
    result
}

fn write_backup_zip(
    snapshot: &Path,
    blobs: &crate::infra::blob::BlobStore,
    path: &Path,
) -> Result<()> {
    let file = std::fs::OpenOptions::new().write(true).create_new(true).open(path)?;
    let mut zip = zip::ZipWriter::new(file);
    let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("history.db", options)?;
    std::io::copy(&mut File::open(snapshot)?, &mut zip)?;

    // Blobs are already compressed (PNG), so store them without a second pass.
    let stored = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let referenced = {
        let conn = open_backup_db(snapshot)?;
        items::referenced_blobs(&conn)?
    };
    for key in &referenced {
        let bytes = blobs.get(key)?;
        zip.start_file(format!("blobs/{key}.bin"), stored)?;
        zip.write_all(&bytes)?;
    }

    zip.start_file("manifest.json", options)?;
    let manifest = serde_json::json!({
        "app": "nexus-clipboard",
        "version": EXPORT_VERSION,
        "created_at": util::now_ms(),
        "blobs": referenced.len(),
    });
    zip.write_all(serde_json::to_string_pretty(&manifest)?.as_bytes())?;

    zip.finish()?.sync_all()?;
    Ok(())
}

const PENDING_RESTORE: &str = "restore-pending";
const MAX_RESTORE_DB: u64 = 8 * 1024 * 1024 * 1024;
const MAX_RESTORE_BLOB: u64 = 128 * 1024 * 1024;

fn open_backup_db(path: &Path) -> Result<rusqlite::Connection> {
    let conn = rusqlite::Connection::open_with_flags(
        path,
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    conn.pragma_update(None, "trusted_schema", false)?;
    let version: i32 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let tables: i32 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_schema WHERE type='table' AND name IN ('items','settings')",
        [],
        |r| r.get(0),
    )?;
    let integrity: String = conn.query_row("PRAGMA quick_check(1)", [], |r| r.get(0))?;
    if tables != 2 || !(1..=crate::infra::db::migrations::target_version()).contains(&version)
        || integrity != "ok"
    {
        return Err(Error::invalid("unsupported or damaged Nexus history database"));
    }
    Ok(conn)
}

/// Validate and stage without replacing a live database or changing its pool.
/// A restart is required; the current history remains available until then.
pub fn restore(state: &AppState, path: &Path) -> Result<PathBuf> {
    let mut archive = zip::ZipArchive::new(File::open(path)?)?;
    {
        let mut header = archive.by_name("manifest.json")
            .map_err(|_| Error::invalid("archive does not contain a Nexus backup manifest"))?;
        if header.size() > 64 * 1024 {
            return Err(Error::invalid("backup manifest exceeds the size limit"));
        }
        let mut manifest = Vec::new();
        (&mut header).take(64 * 1024 + 1).read_to_end(&mut manifest)?;
        let manifest: serde_json::Value = serde_json::from_slice(&manifest)?;
        if manifest["app"].as_str() != Some("nexus-clipboard")
            || manifest["version"].as_u64() != Some(u64::from(EXPORT_VERSION))
        {
            return Err(Error::invalid("unsupported Nexus backup archive format"));
        }
    }
    let pending = state.data_dir.join(PENDING_RESTORE);
    if pending.exists() {
        return Err(Error::invalid("one restore is already scheduled; restart Nexus first"));
    }
    let stage = state.data_dir.join(format!("restore-stage-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&stage)?;
    let result = (|| -> Result<()> {
        let incoming = stage.join("history.db");
        {
            let mut entry = archive.by_name("history.db")
                .map_err(|_| Error::invalid("archive does not contain history.db"))?;
            if entry.size() > MAX_RESTORE_DB {
                return Err(Error::invalid("backup history exceeds the restore size limit"));
            }
            let mut out = File::create(&incoming)?;
            if std::io::copy(&mut (&mut entry).take(MAX_RESTORE_DB + 1), &mut out)? > MAX_RESTORE_DB {
                return Err(Error::invalid("backup history exceeds the restore size limit"));
            }
            out.sync_all()?;
        }

        let staged_db = open_backup_db(&incoming)?;
        let blobs = crate::infra::blob::BlobStore::new(stage.join("blobs"))?;
        for key in items::referenced_blobs(&staged_db)? {
            if key.len() != 64 || !key.bytes().all(|c| c.is_ascii_hexdigit()) {
                return Err(Error::invalid("backup contains an invalid blob reference"));
            }
            let name = format!("blobs/{key}.bin");
            let mut entry = archive.by_name(&name)
                .map_err(|_| Error::invalid("backup is missing a referenced file"))?;
            if entry.size() > MAX_RESTORE_BLOB {
                return Err(Error::invalid("backup file exceeds the restore size limit"));
            }
            let mut bytes = Vec::new();
            (&mut entry).take(MAX_RESTORE_BLOB + 1).read_to_end(&mut bytes)?;
            if bytes.len() as u64 > MAX_RESTORE_BLOB || util::hash_bytes(&bytes) != key {
                return Err(Error::invalid("backup file does not match its content hash"));
            }
            blobs.put(&bytes)?;
        }
        drop(staged_db);
        std::fs::rename(&stage, &pending)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_dir_all(&stage);
    }
    result.map(|()| pending)
}

/// Called before the app opens a pool or installs its clipboard watcher.
/// SQLite's backup API snapshots the existing history and transactionally
/// restores pages into the live database, without renaming a WAL database.
pub fn apply_pending_restore(data_dir: &Path) -> Result<()> {
    let pending = data_dir.join(PENDING_RESTORE);
    if !pending.is_dir() {
        return Ok(());
    }
    let result = (|| -> Result<()> {
        let incoming = open_backup_db(&pending.join("history.db"))?;
        let source_blobs = crate::infra::blob::BlobStore::new(pending.join("blobs"))?;
        let blobs = crate::infra::blob::BlobStore::new(data_dir.join("blobs"))?;
        for key in items::referenced_blobs(&incoming)? {
            let data = source_blobs.get(&key)?;
            if util::hash_bytes(&data) != key {
                return Err(Error::invalid("a staged backup file is damaged"));
            }
            blobs.put(&data)?;
        }

        let live_path = data_dir.join("history.db");
        let old_exists = live_path.is_file();
        let mut live = rusqlite::Connection::open(&live_path)?;
        live.busy_timeout(std::time::Duration::from_secs(5))?;

        if old_exists {
            let archived = data_dir.join(format!("history.replaced-{}.nxbak", uuid::Uuid::new_v4()));
            snapshot_zip(&live, &blobs, data_dir, &archived)?;
        }

        let copy = rusqlite::backup::Backup::new(&incoming, &mut live)?;
        copy.run_to_completion(64, std::time::Duration::from_millis(25), None)?;
        Ok(())
    })();
    if result.is_ok() {
        std::fs::remove_dir_all(&pending)?;
    } else {
        // Leave an inspectable copy but don't retry a broken restore forever.
        let failed = data_dir.join(format!("restore-failed-{}", uuid::Uuid::new_v4()));
        let _ = std::fs::rename(&pending, failed);
    }
    result
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    let tmp = path.with_extension("tmp");
    {
        let mut file = File::create(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    std::fs::rename(&tmp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::item::{Kind, Meta, NewItem};

    fn temp_state() -> (std::sync::Arc<AppState>, PathBuf) {
        let dir = std::env::temp_dir().join(format!("nexus-backup-{}", uuid::Uuid::new_v4()));
        (AppState::new(dir.clone()).unwrap(), dir)
    }

    fn text_item(hash: &str, body: &str) -> NewItem {
        NewItem {
            kind: Kind::Text,
            preview: body.into(),
            body: Some(body.into()),
            blob: None,
            bytes: body.len() as i64,
            meta: Meta::default(),
            hash: hash.into(),
            source_app: Some("test.exe".into()),
            source_title: None,
            sensitive: false,
        }
    }

    #[test]
    fn export_then_import_round_trips() {
        let (source, source_dir) = temp_state();
        {
            let conn = source.conn().unwrap();
            items::insert(&conn, &text_item("h1", "first entry"), None, 1_000).unwrap();
            items::insert(&conn, &text_item("h2", "second entry"), None, 2_000).unwrap();
        }

        let file = source_dir.join("export.json");
        let count = export_json(&source, &file, ExportOptions::default()).unwrap();
        assert_eq!(count, 2);

        let (target, target_dir) = temp_state();
        let report = import_json(&target, &file).unwrap();
        assert_eq!(report.imported, 2);

        // A second import is fully deduplicated.
        let again = import_json(&target, &file).unwrap();
        assert_eq!(again.imported, 0);
        assert_eq!(again.duplicates, 2);

        drop(source);
        drop(target);
        std::fs::remove_dir_all(source_dir).ok();
        std::fs::remove_dir_all(target_dir).ok();
    }

    #[test]
    fn export_omits_secrets_by_default() {
        let (state, dir) = temp_state();
        {
            let conn = state.conn().unwrap();
            let mut secret = text_item("s1", "masked");
            secret.sensitive = true;
            secret.kind = Kind::Secret;
            items::insert(&conn, &secret, Some(b"cipher"), 1_000).unwrap();
            items::insert(&conn, &text_item("h1", "public"), None, 2_000).unwrap();
        }

        let file = dir.join("export.json");
        let count = export_json(&state, &file, ExportOptions::default()).unwrap();
        assert_eq!(count, 1, "the sensitive item should not be exported");

        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn import_rejects_a_foreign_file() {
        let (state, dir) = temp_state();
        let bad = dir.join("bad.json");
        std::fs::write(&bad, "{\"hello\":\"world\"}").unwrap();
        assert!(import_json(&state, &bad).is_err());
        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn restore_keeps_live_history_until_restart_and_saves_rollback() {
        let (source, source_dir) = temp_state();
        items::insert(&source.conn().unwrap(), &text_item("source", "from backup"), None, 10)
            .unwrap();
        let archive = source_dir.join("restore.nxbak");
        backup(&source, &archive).unwrap();

        let (target, target_dir) = temp_state();
        let payload = b"rollback-only sample body";
        let key = target.blobs.put(payload).unwrap();
        let mut target_item = text_item("target", "live history");
        target_item.body = None;
        target_item.blob = Some(key.clone());
        items::insert(&target.conn().unwrap(), &target_item, None, 20).unwrap();
        restore(&target, &archive).unwrap();
        assert!(restore(&target, &archive).is_err());
        let live_preview: String = target.conn().unwrap()
            .query_row("SELECT preview FROM items", [], |r| r.get(0)).unwrap();
        assert_eq!(live_preview, "live history");
        drop(target);

        let restarted = AppState::new(target_dir.clone()).unwrap();
        let restored: String = restarted.conn().unwrap()
            .query_row("SELECT preview FROM items", [], |r| r.get(0)).unwrap();
        assert_eq!(restored, "from backup");
        assert!(!target_dir.join(PENDING_RESTORE).exists());
        let rollback_file = std::fs::read_dir(&target_dir).unwrap().flatten()
            .find(|f| f.file_name().to_string_lossy().starts_with("history.replaced-")).unwrap();
        // Simulate orphan cleanup after replacing the history: rollback must
        // bring back its own copy, not depend on the live blob store.
        restarted.blobs.remove(&key).unwrap();
        restore(&restarted, &rollback_file.path()).unwrap();
        drop(restarted);
        let rolled_back = AppState::new(target_dir.clone()).unwrap();
        let preview: String = rolled_back.conn().unwrap()
            .query_row("SELECT preview FROM items", [], |r| r.get(0)).unwrap();
        assert_eq!(preview, "live history");
        assert_eq!(rolled_back.blobs.get(&key).unwrap(), payload);
        drop(rolled_back);
        drop(source);
        std::fs::remove_dir_all(source_dir).ok();
        std::fs::remove_dir_all(target_dir).ok();
    }

    #[test]
    fn corrupt_backup_is_never_scheduled() {
        let (state, dir) = temp_state();
        items::insert(&state.conn().unwrap(), &text_item("keep", "live history"), None, 30)
            .unwrap();
        let archive = dir.join("damaged.nxbak");
        let mut zip = zip::ZipWriter::new(File::create(&archive).unwrap());
        let options = SimpleFileOptions::default();
        zip.start_file("manifest.json", options).unwrap();
        zip.write_all(br#"{"app":"nexus-clipboard","version":1}"#).unwrap();
        zip.start_file("history.db", options).unwrap();
        zip.write_all(b"not a database").unwrap();
        zip.finish().unwrap();
        assert!(restore(&state, &archive).is_err());
        assert!(!dir.join(PENDING_RESTORE).exists());
        let preview: String = state.conn().unwrap()
            .query_row("SELECT preview FROM items", [], |r| r.get(0)).unwrap();
        assert_eq!(preview, "live history");
        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn backup_produces_a_readable_archive() {
        let (state, dir) = temp_state();
        {
            let conn = state.conn().unwrap();
            items::insert(&conn, &text_item("h1", "backed up"), None, 1_000).unwrap();
        }

        let archive = dir.join("snapshot.nxbak");
        let size = backup(&state, &archive).unwrap();
        assert!(size > 0);

        let file = File::open(&archive).unwrap();
        let mut zip = zip::ZipArchive::new(file).unwrap();
        assert!(zip.by_name("history.db").is_ok());
        assert!(zip.by_name("manifest.json").is_ok());

        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }
}
