mod m3u;
mod models;
mod store;
mod xmltv;
mod xtream;

use models::*;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

pub struct AppState {
    pub http: reqwest::Client,
    pub xmltv_raw: Mutex<HashMap<String, Arc<String>>>,
}

fn profiles_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(store::data_dir(app)?.join("profiles.json"))
}

fn favorites_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(store::data_dir(app)?.join("favorites.json"))
}

fn playlist_path(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    Ok(store::data_dir(app)?.join("playlists").join(format!("{id}.json")))
}

fn xmltv_path(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    Ok(store::data_dir(app)?.join("xmltv").join(format!("{id}.xml")))
}

fn read_profiles(app: &tauri::AppHandle) -> Vec<Profile> {
    match profiles_path(app) {
        Ok(path) => store::read_json(path),
        Err(_) => vec![],
    }
}

#[tauri::command]
fn list_profiles(app: tauri::AppHandle) -> Vec<Profile> {
    let mut list = read_profiles(&app);
    list.sort_by_key(|p| p.created_at);
    list
}

#[tauri::command]
fn save_profile(app: tauri::AppHandle, input: ProfileInput) -> Result<Profile, String> {
    let mut profiles = read_profiles(&app);
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err("Dai un nome al profilo.".into());
    }
    let kind = match input.kind.as_str() {
        "xtream" => "xtream".to_string(),
        "m3u" => "m3u".to_string(),
        _ => return Err("Tipo di sorgente non valido.".into()),
    };
    let password = input.password.clone().unwrap_or_default();
    let now = xtream::now_secs();
    let epg_url = input
        .epg_url
        .clone()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    // Validazione campi obbligatori
    if kind == "m3u" {
        let url = input.m3u_url.clone().unwrap_or_default().trim().to_string();
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Err("Inserisci un link M3U valido (http/https).".into());
        }
    } else {
        let host = input.host.clone().unwrap_or_default().trim().to_string();
        let user = input.username.clone().unwrap_or_default().trim().to_string();
        if host.is_empty() {
            return Err("Inserisci l'host del portale Xtream.".into());
        }
        let is_new = input.id.as_deref().unwrap_or("").is_empty();
        if user.is_empty() {
            return Err("Inserisci lo username Xtream.".into());
        }
        if is_new && password.is_empty() {
            return Err("Inserisci la password Xtream.".into());
        }
    }

    if let Some(id) = input.id.clone().filter(|s| !s.is_empty()) {
        let Some(existing) = profiles.iter_mut().find(|p| p.id == id) else {
            return Err("Profilo non trovato.".into());
        };
        existing.name = name;
        existing.kind = kind.clone();
        existing.epg_url = epg_url;
        if kind == "m3u" {
            existing.m3u_url = Some(input.m3u_url.clone().unwrap_or_default().trim().to_string());
            existing.host = None;
            existing.port = None;
            existing.https = None;
            existing.username = None;
        } else {
            existing.host = Some(input.host.clone().unwrap_or_default().trim().to_string());
            existing.port = input
                .port
                .clone()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            existing.https = Some(input.https.unwrap_or(false));
            existing.username = Some(input.username.clone().unwrap_or_default().trim().to_string());
            existing.m3u_url = None;
        }
        if kind == "xtream" && !password.is_empty() {
            store::set_secret(&app, &id, &password)?;
        }
        let updated = existing.clone();
        store::write_json(profiles_path(&app)?, &profiles)?;
        Ok(updated)
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        let profile = Profile {
            id: id.clone(),
            name,
            kind: kind.clone(),
            host: if kind == "xtream" {
                Some(input.host.clone().unwrap_or_default().trim().to_string())
            } else {
                None
            },
            port: if kind == "xtream" {
                input
                    .port
                    .clone()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
            } else {
                None
            },
            https: if kind == "xtream" {
                Some(input.https.unwrap_or(false))
            } else {
                None
            },
            username: if kind == "xtream" {
                Some(input.username.clone().unwrap_or_default().trim().to_string())
            } else {
                None
            },
            m3u_url: if kind == "m3u" {
                Some(input.m3u_url.clone().unwrap_or_default().trim().to_string())
            } else {
                None
            },
            epg_url,
            created_at: now,
            last_sync: None,
        };
        if kind == "xtream" {
            store::set_secret(&app, &id, &password)?;
        }
        profiles.push(profile.clone());
        store::write_json(profiles_path(&app)?, &profiles)?;
        Ok(profile)
    }
}

#[tauri::command]
fn delete_profile(app: tauri::AppHandle, state: tauri::State<'_, AppState>, id: String) -> Result<(), String> {
    let mut profiles = read_profiles(&app);
    profiles.retain(|p| p.id != id);
    store::write_json(profiles_path(&app)?, &profiles)?;
    store::delete_secret(&app, &id);

    if let Ok(path) = playlist_path(&app, &id) {
        let _ = std::fs::remove_file(path);
    }
    if let Ok(path) = xmltv_path(&app, &id) {
        let _ = std::fs::remove_file(path);
    }
    if let Ok(mut map) = state.xmltv_raw.lock() {
        map.remove(&id);
    }
    let fav_path = favorites_path(&app)?;
    let mut favs: HashMap<String, Favorites> = store::read_json(fav_path.clone());
    if favs.remove(&id).is_some() {
        let _ = store::write_json(fav_path, &favs);
    }
    Ok(())
}

#[tauri::command]
async fn sync_profile(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<Playlist, String> {
    let profiles = read_profiles(&app);
    let profile = profiles
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or_else(|| "Profilo non trovato.".to_string())?;

    let playlist = if profile.kind == "xtream" {
        let secret = store::get_secret(&app, &id)?;
        xtream::fetch_playlist(&state.http, &profile, &secret, &id).await?
    } else {
        let url = profile.m3u_url.clone().unwrap_or_default();
        let resp = state
            .http
            .get(&url)
            .header(reqwest::header::ACCEPT, "audio/x-mpegurl, application/x-mpegURL, text/plain, */*")
            .timeout(Duration::from_secs(90))
            .send()
            .await
            .map_err(xtream::sanitize_err)?;
        let status = resp.status();
        if !status.is_success() {
            return Err(format!("Il server della playlist ha risposto HTTP {}.", status.as_u16()));
        }
        let bytes = resp.bytes().await.map_err(xtream::sanitize_err)?;
        if bytes.len() > 80 * 1024 * 1024 {
            return Err("Playlist troppo grande (oltre 80 MB).".into());
        }
        let text = String::from_utf8_lossy(&bytes);
        let parsed = m3u::parse(&text);
        if parsed.live.is_empty() && parsed.movies.is_empty() {
            return Err("Nessun canale trovato: il link non sembra una playlist M3U valida.".into());
        }
        Playlist {
            profile_id: id.clone(),
            kind: "m3u".into(),
            epg_url: parsed.epg_url.or_else(|| profile.epg_url.clone()),
            live: parsed.live,
            movies: parsed.movies,
            series: vec![],
            updated_at: xtream::now_secs(),
        }
    };

    store::write_json(playlist_path(&app, &id)?, &playlist)?;

    let mut profiles = read_profiles(&app);
    if let Some(p) = profiles.iter_mut().find(|p| p.id == id) {
        p.last_sync = Some(xtream::now_secs());
        let _ = store::write_json(profiles_path(&app)?, &profiles);
    }
    Ok(playlist)
}

#[tauri::command]
fn get_playlist(app: tauri::AppHandle, id: String) -> Option<Playlist> {
    let path = playlist_path(&app, &id).ok()?;
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str::<Playlist>(&text).ok()
}

#[tauri::command]
async fn get_series_info(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    profile_id: String,
    series_id: String,
    fallback_name: Option<String>,
) -> Result<SeriesDetail, String> {
    let profile = read_profiles(&app)
        .into_iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| "Profilo non trovato.".to_string())?;
    if profile.kind != "xtream" {
        return Err("I dettagli delle serie sono disponibili solo con i profili Xtream Codes.".into());
    }
    let secret = store::get_secret(&app, &profile_id)?;
    xtream::fetch_series_info(
        &state.http,
        &profile,
        &secret,
        &series_id,
        fallback_name.as_deref().unwrap_or("Serie"),
    )
    .await
}

const XMLTV_TTL_SECS: u64 = 12 * 3600;
const XMLTV_MAX_BYTES: usize = 120 * 1024 * 1024;

async fn load_xmltv(
    state: &AppState,
    app: &tauri::AppHandle,
    profile: &Profile,
) -> Result<Arc<String>, String> {
    if let Ok(map) = state.xmltv_raw.lock() {
        if let Some(raw) = map.get(&profile.id) {
            return Ok(raw.clone());
        }
    }
    let path = xmltv_path(app, &profile.id)?;
    let mut cached: Option<String> = None;
    let mut fresh = false;
    if let Ok(meta) = std::fs::metadata(&path) {
        if let Ok(modified) = meta.modified() {
            if let Ok(age) = SystemTime::now().duration_since(modified) {
                fresh = age.as_secs() < XMLTV_TTL_SECS;
            }
        }
        if fresh {
            if let Ok(bytes) = std::fs::read(&path) {
                cached = Some(String::from_utf8_lossy(&bytes).into_owned());
            }
        }
    }

    if !fresh {
        let mut url = profile.epg_url.clone().filter(|u| !u.is_empty());
        if url.is_none() {
            if let Ok(p) = playlist_path(app, &profile.id) {
                if let Ok(text) = std::fs::read_to_string(p) {
                    if let Ok(pl) = serde_json::from_str::<Playlist>(&text) {
                        url = pl.epg_url.filter(|u| !u.is_empty());
                    }
                }
            }
        }
        let Some(url) = url else {
            if let Some(c) = cached {
                let arc = Arc::new(c);
                if let Ok(mut map) = state.xmltv_raw.lock() {
                    map.insert(profile.id.clone(), arc.clone());
                }
                return Ok(arc);
            }
            return Err("Nessuna guida EPG configurata per questo profilo: aggiungi il link XMLTV nelle impostazioni del profilo.".into());
        };
        let result = async {
            let resp = state
                .http
                .get(&url)
                .timeout(Duration::from_secs(120))
                .send()
                .await
                .map_err(xtream::sanitize_err)?;
            let status = resp.status();
            if !status.is_success() {
                return Err(format!("La guida EPG ha risposto HTTP {}.", status.as_u16()));
            }
            let bytes = resp.bytes().await.map_err(xtream::sanitize_err)?;
            if bytes.len() > XMLTV_MAX_BYTES {
                return Err("Guida EPG troppo grande (oltre 120 MB).".into());
            }
            Ok::<Vec<u8>, String>(bytes.to_vec())
        }
        .await;

        match result {
            Ok(bytes) => {
                if let Some(parent) = path.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                let _ = std::fs::write(&path, &bytes);
                cached = Some(String::from_utf8_lossy(&bytes).into_owned());
            }
            Err(e) => {
                // se il download aggiornato fallisce ma esiste una copia vecchia, usa quella
                if cached.is_none() {
                    if let Ok(bytes) = std::fs::read(&path) {
                        cached = Some(String::from_utf8_lossy(&bytes).into_owned());
                    }
                }
                if cached.is_none() {
                    return Err(format!("Guida EPG non scaricata: {e}"));
                }
            }
        }
    }

    let raw = cached.ok_or_else(|| "Guida EPG non disponibile.".to_string())?;
    let arc = Arc::new(raw);
    if let Ok(mut map) = state.xmltv_raw.lock() {
        map.insert(profile.id.clone(), arc.clone());
    }
    Ok(arc)
}

#[tauri::command]
async fn epg_channel(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    profile_id: String,
    mode: String,
    stream_id: Option<String>,
    tvg_id: Option<String>,
) -> Result<Vec<EpgProgram>, String> {
    let profile = read_profiles(&app)
        .into_iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| "Profilo non trovato.".to_string())?;

    if profile.kind == "xtream" {
        let Some(sid) = stream_id.filter(|s| !s.is_empty()) else {
            return Ok(vec![]);
        };
        let secret = store::get_secret(&app, &profile_id)?;
        if mode == "now" {
            xtream::fetch_epg_short(&state.http, &profile, &secret, &sid).await
        } else {
            xtream::fetch_epg_day(&state.http, &profile, &secret, &sid).await
        }
    } else {
        let Some(tvg) = tvg_id.filter(|t| !t.trim().is_empty()) else {
            return Ok(vec![]);
        };
        let raw = load_xmltv(&state, &app, &profile).await?;
        let mut wanted = HashSet::new();
        wanted.insert(tvg.clone());
        let mut parsed = xmltv::parse_filtered(&raw, &wanted);
        Ok(parsed.remove(&tvg).unwrap_or_default())
    }
}

fn read_favorites_map(app: &tauri::AppHandle) -> HashMap<String, Favorites> {
    match favorites_path(app) {
        Ok(path) => store::read_json(path),
        Err(_) => HashMap::new(),
    }
}

#[tauri::command]
fn get_favorites(app: tauri::AppHandle, profile_id: String) -> Favorites {
    read_favorites_map(&app).remove(&profile_id).unwrap_or_default()
}

#[tauri::command]
fn toggle_favorite(
    app: tauri::AppHandle,
    profile_id: String,
    kind: String,
    item_id: String,
) -> Result<Favorites, String> {
    let mut map = read_favorites_map(&app);
    let fav = map.entry(profile_id).or_default();
    let list = match kind.as_str() {
        "channels" => &mut fav.channels,
        "movies" => &mut fav.movies,
        "series" => &mut fav.series,
        _ => return Err("Tipo di preferito non valido.".into()),
    };
    if let Some(pos) = list.iter().position(|x| x == &item_id) {
        list.remove(pos);
    } else {
        list.push(item_id);
    }
    let updated = fav.clone();
    store::write_json(favorites_path(&app)?, &map)?;
    Ok(updated)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http = reqwest::Client::builder()
        .user_agent("ROMMATTV/0.1 (Tauri)")
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .expect("client HTTP non inizializzato");

    tauri::Builder::default()
        .manage(AppState {
            http,
            xmltv_raw: Mutex::new(HashMap::new()),
        })
        .plugin(tauri_plugin_video::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            list_profiles,
            save_profile,
            delete_profile,
            sync_profile,
            get_playlist,
            get_series_info,
            epg_channel,
            get_favorites,
            toggle_favorite
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di ROMMAT TV");
}
