use serde::de::DeserializeOwned;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const SERVICE: &str = "rommat-tv";

pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cartella dati non disponibile: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Impossibile creare la cartella dati: {e}"))?;
    Ok(dir)
}

pub fn read_json<T: DeserializeOwned + Default>(path: PathBuf) -> T {
    match fs::read_to_string(&path) {
        Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
        Err(_) => T::default(),
    }
}

pub fn write_json<T: Serialize>(path: PathBuf, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string(value).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|e| format!("Scrittura non riuscita: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Salvataggio non riuscito: {e}"))
}

fn fallback_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let dir = data_dir(app)?.join("secrets");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(id))
}

fn write_private(path: &PathBuf, value: &str) -> Result<(), String> {
    fs::write(path, value).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

/// Salva la password nel portachiavi di sistema; se non disponibile usa un file
/// privato (permessi 0600) nella cartella dati dell'app.
pub fn set_secret(app: &AppHandle, id: &str, secret: &str) -> Result<(), String> {
    match keyring::Entry::new(SERVICE, id) {
        Ok(entry) if entry.set_password(secret).is_ok() => {
            if let Ok(path) = fallback_path(app, id) {
                let _ = fs::remove_file(path);
            }
            Ok(())
        }
        _ => {
            let path = fallback_path(app, id)?;
            write_private(&path, secret)
        }
    }
}

pub fn get_secret(app: &AppHandle, id: &str) -> Result<String, String> {
    if let Ok(entry) = keyring::Entry::new(SERVICE, id) {
        if let Ok(pw) = entry.get_password() {
            if !pw.is_empty() {
                return Ok(pw);
            }
        }
    }
    if let Ok(path) = fallback_path(app, id) {
        if let Ok(pw) = fs::read_to_string(path) {
            if !pw.is_empty() {
                return Ok(pw);
            }
        }
    }
    Err("Password non trovata nel portachiavi: modifica il profilo e reinseriscila.".into())
}

pub fn delete_secret(app: &AppHandle, id: &str) {
    if let Ok(entry) = keyring::Entry::new(SERVICE, id) {
        let _ = entry.delete_credential();
    }
    if let Ok(path) = fallback_path(app, id) {
        let _ = fs::remove_file(path);
    }
}
