//! The provider credential is a separate vault-encrypted setting. The
//! encrypted data includes its provider and destination, so an edited settings
//! row cannot redirect an existing credential to another endpoint.

use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::Connection;
use zeroize::Zeroizing;

use crate::config::{AiProvider, AiSettings};
use crate::error::{Error, Result};
use crate::infra::{crypto::{self, VaultKey}, db::meta};

const KEY: &str = "ai_credential_v1";

fn destination(ai: &AiSettings) -> (AiProvider, &str) {
    (ai.provider, ai.base_url.as_deref().unwrap_or("").trim().trim_end_matches('/'))
}

fn read(conn: &Connection) -> Result<Option<Vec<u8>>> {
    meta::get_setting_raw(conn, KEY)?.map(|raw| {
        STANDARD.decode(raw).map_err(|_| Error::Crypto("unreadable provider credential".into()))
    }).transpose()
}

pub fn exists(conn: &Connection) -> Result<bool> {
    Ok(meta::get_setting_raw(conn, KEY)?.is_some())
}

/// Called inside the same transaction as the public settings update.
pub fn save(
    conn: &Connection,
    previous: &AiSettings,
    next: &mut AiSettings,
    vault: Option<&VaultKey>,
) -> Result<()> {
    let changed = destination(previous) != destination(next);
    // Pre-upgrade versions kept the key directly in the app settings JSON.
    // Only migrate it if this is still the same provider and destination.
    let submitted = next.api_key.take().or_else(|| {
        if changed { None } else { previous.api_key.clone() }
    }).map(Zeroizing::new);
    match submitted.as_deref().map(|s| s.trim()) {
        Some("") => { conn.execute("DELETE FROM settings WHERE key = ?1", [KEY])?; }
        Some(secret) => {
            let key = vault.ok_or(Error::VaultLocked)?;
            let plain = Zeroizing::new(serde_json::to_vec(&(destination(next), secret))?);
            let encrypted = crypto::encrypt(key, &plain)?;
            meta::set_setting_raw(conn, KEY, &STANDARD.encode(encrypted))?;
        }
        None if changed => { conn.execute("DELETE FROM settings WHERE key = ?1", [KEY])?; }
        None => {}
    }
    next.api_key_set = exists(conn)?;
    Ok(())
}

/// Only call in direct response to an explicit AI request, never on preview.
pub fn for_request(
    conn: &Connection,
    ai: &AiSettings,
    vault: Option<&VaultKey>,
) -> Result<Option<Zeroizing<String>>> {
    let Some(cipher) = read(conn)? else { return Ok(None) };
    let key = vault.ok_or(Error::VaultLocked)?;
    let plain = Zeroizing::new(crypto::decrypt(key, &cipher)?);
    let ((provider, endpoint), secret): ((AiProvider, String), String) = serde_json::from_slice(&plain)?;
    let secret = Zeroizing::new(secret);
    if (provider, endpoint.as_str()) != destination(ai) {
        return Err(Error::Ai("provider changed; enter a new API key".into()));
    }
    Ok(Some(secret))
}

/// Rekey together with the history in the vault-change transaction.
pub fn rotate(conn: &Connection, old: &VaultKey, new: &VaultKey) -> Result<()> {
    if let Some(cipher) = read(conn)? {
        let plain = Zeroizing::new(crypto::decrypt(old, &cipher)?);
        let encrypted = crypto::encrypt(new, &plain)?;
        meta::set_setting_raw(conn, KEY, &STANDARD.encode(encrypted))?;
    }
    Ok(())
}
