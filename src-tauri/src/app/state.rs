//! Application state: the single object every command and background task
//! borrows from.
//!
//! Locking policy — settings and the ignore list are read on every clipboard
//! event and written rarely. A separate operation mutex serializes key changes
//! with encrypted writes: acquire a DB connection first, then this mutex,
//! then any transaction. Never hold a guard across an await.

use std::path::PathBuf;
use std::sync::Arc;

use parking_lot::{Mutex, RwLock};

use crate::config::Settings;
use crate::error::{Error, Result};
use crate::infra::blob::BlobStore;
use crate::infra::clipboard::WatcherHandle;
use crate::infra::credentials;
use crate::infra::crypto::VaultKey;
use crate::infra::db::{self, meta, Conn, Db};

pub struct AppState {
    /// SQLite connection pool.
    pub db: Db,
    /// Content-addressed store for images and oversized text.
    pub blobs: BlobStore,
    /// Root directory holding the database, blobs and backups.
    pub data_dir: PathBuf,

    settings: RwLock<Settings>,
    /// Lower-cased executable names we never capture from.
    ignored_apps: RwLock<Vec<String>>,
    vault: Mutex<Option<VaultKey>>,
    vault_operation: Mutex<()>,
    watcher: Mutex<Option<WatcherHandle>>,
    /// Handle of the window that had focus before the launcher appeared, so a
    /// paste can be delivered back to it.
    last_focus: Mutex<isize>,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Result<Arc<Self>> {
        std::fs::create_dir_all(&data_dir)?;

        if let Err(error) = crate::features::backup::apply_pending_restore(&data_dir) {
            tracing::warn!(?error, "could not apply pending history restore");
        }

        let db = db::open(&data_dir.join("history.db"))?;
        let blobs = BlobStore::new(data_dir.join("blobs"))?;

        let (settings, ignored) = {
            let conn = db.get()?;
            let mut settings = Settings::load(&conn);
            settings.ai.api_key_set = credentials::exists(&conn)?
                || settings.ai.api_key.as_deref().is_some_and(|s| !s.trim().is_empty());
            settings.ai.api_key = None;
            let ignored = meta::list_ignored_apps(&conn)?;
            (settings, ignored)
        };

        let state = Arc::new(Self {
            db,
            blobs,
            data_dir,
            settings: RwLock::new(settings),
            ignored_apps: RwLock::new(normalize_apps(ignored)),
            vault: Mutex::new(None),
            vault_operation: Mutex::new(()),
            watcher: Mutex::new(None),
            last_focus: Mutex::new(0),
        });

        state.seed_default_ignores()?;

        // Opening the vault belongs to state construction, not to the Tauri
        // lifecycle: "a live AppState can encrypt secrets" is an invariant the
        // capture pipeline relies on, and tests must be able to depend on it
        // without booting a window.
        if let Err(e) = state.open_vault() {
            tracing::warn!(?e, "vault unavailable; protected captures will be masked only");
        }
        if state.is_vault_unlocked() {
            state.migrate_provider_key()?;
        }

        Ok(state)
    }

    /// Unlock the vault, creating a machine-keyed one on first run.
    ///
    /// A passphrase-protected vault stays locked until the user unlocks it
    /// explicitly, which is the whole point of setting one.
    fn open_vault(&self) -> Result<()> {
        let conn = self.conn()?;

        match crate::config::load_vault(&conn)? {
            Some(cfg) if !cfg.passphrase => {
                let key = crate::infra::crypto::unlock(&cfg, None)?;
                self.set_vault_key(Some(key));
            }
            Some(_) => {}
            None => {
                let (cfg, key) = crate::infra::crypto::init(None)?;
                crate::config::save_vault(&conn, &cfg)?;
                self.set_vault_key(Some(key));
            }
        }

        Ok(())
    }

    // --- database ---------------------------------------------------------

    pub fn conn(&self) -> Result<Conn> {
        self.db.get().map_err(Error::Pool)
    }

    // --- settings ---------------------------------------------------------

    /// A snapshot of the current settings. Cloning avoids holding the lock
    /// while the caller does real work.
    pub fn settings(&self) -> Settings {
        self.settings.read().clone()
    }

    pub fn save_settings(&self, mut next: Settings) -> Result<()> {
        let mut conn = self.conn()?;
        let _guard = self.vault_operation();
        let previous = Settings::load(&conn);
        let tx = conn.transaction()?;
        credentials::save(&tx, &previous.ai, &mut next.ai, self.vault_key().as_ref())?;
        next.save(&tx)?;
        tx.commit()?;
        *self.settings.write() = next;
        Ok(())
    }

    /// Migrate pre-upgrade settings as soon as a key is available. A protected
    /// vault must be unlocked first; do not destroy its legacy credential.
    pub fn migrate_provider_key(&self) -> Result<()> {
        let legacy = Settings::load(&self.conn()?).ai.api_key.is_some();
        if legacy {
            self.save_settings(self.settings())?;
        }
        Ok(())
    }

    pub(crate) fn provider_key(
        &self,
        ai: &crate::config::AiSettings,
    ) -> Result<Option<zeroize::Zeroizing<String>>> {
        let conn = self.conn()?;
        let _guard = self.vault_operation();
        credentials::for_request(&conn, ai, self.vault_key().as_ref())
    }

    /// Mutate settings in place and persist the result.
    pub fn update_settings(&self, f: impl FnOnce(&mut Settings)) -> Result<Settings> {
        let mut next = self.settings();
        f(&mut next);
        self.save_settings(next)?;
        Ok(self.settings())
    }

    // --- ignore list ------------------------------------------------------

    /// Applications whose clipboard writes we never record. Password managers
    /// ship this behaviour by default and users expect it.
    fn seed_default_ignores(&self) -> Result<()> {
        const DEFAULTS: &[&str] = &[
            "1Password.exe",
            "KeePass.exe",
            "KeePassXC.exe",
            "Bitwarden.exe",
            "LastPass.exe",
            "Dashlane.exe",
            "NordPass.exe",
            "ProtonPass.exe",
            "enpass.exe",
        ];

        const SEEDED: &str = "ignored_apps_initialized";
        let mut conn = self.conn()?;
        if meta::get_setting_raw(&conn, SEEDED)?.is_some() {
            return Ok(());
        }
        let tx = conn.transaction()?;
        if meta::list_ignored_apps(&tx)?.is_empty() {
            for app in DEFAULTS {
                meta::add_ignored_app(&tx, app)?;
            }
        }
        let apps = meta::list_ignored_apps(&tx)?;
        meta::set_setting_raw(&tx, SEEDED, "true")?;
        tx.commit()?;
        *self.ignored_apps.write() = normalize_apps(apps);
        Ok(())
    }

    pub fn is_ignored_app(&self, app: &str) -> bool {
        let needle = normalize_app(app);
        self.ignored_apps.read().iter().any(|a| {
            *a == needle || needle.strip_suffix(a.as_str()).is_some_and(|prefix| prefix.ends_with('.'))
        })
    }

    pub fn reload_ignored_apps(&self) -> Result<Vec<String>> {
        let conn = self.conn()?;
        let apps = meta::list_ignored_apps(&conn)?;
        *self.ignored_apps.write() = normalize_apps(apps.clone());
        Ok(apps)
    }

    // --- vault ------------------------------------------------------------

    pub(crate) fn vault_operation(&self) -> parking_lot::MutexGuard<'_, ()> {
        self.vault_operation.lock()
    }

    pub fn vault_key(&self) -> Option<VaultKey> {
        self.vault.lock().clone()
    }

    pub fn set_vault_key(&self, key: Option<VaultKey>) {
        *self.vault.lock() = key;
    }

    pub fn is_vault_unlocked(&self) -> bool {
        self.vault.lock().is_some()
    }

    /// Decrypt a stored payload, or explain why it cannot be read.
    pub fn decrypt(&self, cipher: &[u8]) -> Result<String> {
        let key = self.vault_key().ok_or(Error::VaultLocked)?;
        crate::infra::crypto::decrypt_str(&key, cipher)
    }

    // --- watcher ----------------------------------------------------------

    pub fn set_watcher(&self, handle: WatcherHandle) {
        *self.watcher.lock() = Some(handle);
    }

    pub fn watcher(&self) -> Option<WatcherHandle> {
        self.watcher.lock().clone()
    }

    /// Suppress the echo only when an actual clipboard write succeeds.
    pub fn write_clipboard(&self, write: impl FnOnce() -> Result<()>) -> Result<()> {
        match self.watcher() {
            Some(watcher) => watcher.write_clipboard(write),
            None => write(),
        }
    }

    // --- focus ------------------------------------------------------------

    /// Remember which window to paste into. Called just before showing the
    /// launcher, while the target still has focus.
    pub fn remember_focus(&self, hwnd: isize) {
        *self.last_focus.lock() = hwnd;
    }

    pub fn last_focus(&self) -> isize {
        *self.last_focus.lock()
    }
}

fn normalize_app(app: &str) -> String {
    // Accept a Windows executable, a full path, or a Linux application class.
    let name = app.trim().rsplit(['/', '\\']).next().unwrap_or("").to_lowercase();
    name.strip_suffix(".exe").unwrap_or(&name).to_owned()
}

fn normalize_apps(apps: Vec<String>) -> Vec<String> {
    apps.iter().map(|a| normalize_app(a)).filter(|a| !a.is_empty()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_state() -> (Arc<AppState>, PathBuf) {
        let dir = std::env::temp_dir().join(format!("nexus-state-{}", uuid::Uuid::new_v4()));
        let state = AppState::new(dir.clone()).unwrap();
        (state, dir)
    }

    #[test]
    fn seeds_password_managers_on_first_run() {
        let (state, dir) = temp_state();
        assert!(state.is_ignored_app("1Password.exe"));
        assert!(state.is_ignored_app("bitwarden.exe"), "matching must be case-insensitive");
        assert!(state.is_ignored_app("org.keepassxc.KeePassXC"));
        assert!(state.is_ignored_app(r"C:\Tools\Bitwarden.EXE"));
        assert!(!state.is_ignored_app("notepad.exe"));
        assert!(!state.is_ignored_app("notbitwarden.exe"));
        let conn = state.conn().unwrap();
        for app in meta::list_ignored_apps(&conn).unwrap() {
            meta::remove_ignored_app(&conn, &app).unwrap();
        }
        drop(conn);
        drop(state);
        let reopened = AppState::new(dir.clone()).unwrap();
        assert!(!reopened.is_ignored_app("bitwarden"));
        drop(reopened);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn provider_key_is_write_only_encrypted_and_bound_to_its_endpoint() {
        let (state, dir) = temp_state();
        let marker = "synthetic-provider-marker";
        let mut next = state.settings();
        next.ai.provider = crate::config::AiProvider::Custom;
        next.ai.base_url = Some("http://localhost:11434".into());
        next.ai.api_key = Some(marker.into());
        assert!(!format!("{next:?}").contains(marker));
        assert!(!serde_json::to_string(&next).unwrap().contains(marker));
        state.save_settings(next).unwrap();

        let ai = state.settings().ai;
        assert!(ai.api_key_set && ai.api_key.is_none());
        let conn = state.conn().unwrap();
        let found: i64 = conn.query_row(
            "SELECT count(*) FROM settings WHERE instr(value, ?1) > 0",
            [marker], |r| r.get(0),
        ).unwrap();
        assert_eq!(found, 0);
        assert!(state.provider_key(&ai).unwrap().unwrap().as_str() == marker);
        let mut redirected = ai.clone();
        redirected.base_url = Some("https://example.invalid".into());
        assert!(state.provider_key(&redirected).is_err());
        let old = state.vault_key().unwrap();
        state.set_vault_key(None);
        assert!(matches!(state.provider_key(&ai), Err(Error::VaultLocked)));
        let (_, new) = crate::infra::crypto::init(Some("fixture")).unwrap();
        credentials::rotate(&conn, &old, &new).unwrap();
        state.set_vault_key(Some(new));
        assert!(state.provider_key(&ai).unwrap().unwrap().as_str() == marker);
        let changed = state.update_settings(|s| s.ai = redirected).unwrap();
        assert!(!changed.ai.api_key_set);
        assert!(state.provider_key(&changed.ai).unwrap().is_none());
        drop(conn);
        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn existing_plaintext_provider_key_is_migrated_on_restart() {
        let (state, dir) = temp_state();
        let conn = state.conn().unwrap();
        meta::set_setting_raw(&conn, "app",
            r#"{"ai":{"provider":"openai","api_key":"legacy-fixture"}}"#).unwrap();
        drop(conn);
        drop(state);
        let reopened = AppState::new(dir.clone()).unwrap();
        let ai = reopened.settings().ai;
        assert!(ai.api_key.is_none() && ai.api_key_set);
        assert!(reopened.provider_key(&ai).unwrap().unwrap().as_str() == "legacy-fixture");
        let raw = meta::get_setting_raw(&reopened.conn().unwrap(), "app").unwrap().unwrap();
        assert!(!raw.contains("legacy-fixture"));
        reopened.update_settings(|s| s.ai.api_key = Some(String::new())).unwrap();
        assert!(!reopened.settings().ai.api_key_set);
        drop(reopened);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn settings_persist_across_reload() {
        let (state, dir) = temp_state();
        state.update_settings(|s| s.accent = "#123456".into()).unwrap();
        drop(state);

        let reopened = AppState::new(dir.clone()).unwrap();
        assert_eq!(reopened.settings().accent, "#123456");
        drop(reopened);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn vault_opens_on_a_fresh_install() {
        // With no passphrase configured the vault is machine-keyed, so secret
        // capture works from the very first copy.
        let (state, dir) = temp_state();
        assert!(state.is_vault_unlocked());

        let key = state.vault_key().unwrap();
        let blob = crate::infra::crypto::encrypt_str(&key, "token").unwrap();
        assert_eq!(state.decrypt(&blob).unwrap(), "token");

        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn decrypting_garbage_fails_without_panicking() {
        let (state, dir) = temp_state();
        assert!(state.decrypt(b"not a real ciphertext").is_err());
        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn locking_makes_secrets_unreadable() {
        let (state, dir) = temp_state();
        let key = state.vault_key().unwrap();
        let blob = crate::infra::crypto::encrypt_str(&key, "token").unwrap();

        state.set_vault_key(None);
        assert!(matches!(state.decrypt(&blob), Err(Error::VaultLocked)));

        drop(state);
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn focus_is_remembered() {
        let (state, dir) = temp_state();
        state.remember_focus(4242);
        assert_eq!(state.last_focus(), 4242);
        std::fs::remove_dir_all(dir).ok();
    }
}
