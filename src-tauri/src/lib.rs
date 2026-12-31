mod m3u;
mod models;
mod store;
mod xmltv;
mod xtream;

use models::*;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize};

pub struct AppState {
    pub http: reqwest::Client,
    pub xmltv_raw: Mutex<HashMap<String, Arc<String>>>,
    pub downloads: Mutex<Option<Vec<DownloadItem>>>,
    pub download_cancel: Mutex<HashSet<String>>,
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

const MAIN_WINDOW: &str = "main";
const PIP_MIN_WIDTH: f64 = 1080.0;
const PIP_MIN_HEIGHT: f64 = 700.0;

#[derive(Clone)]
struct PipSaved {
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    always_on_top: bool,
    resizable: bool,
    decorations: bool,
    maximized: bool,
    hyprland_floating: Option<bool>,
}

#[derive(Default)]
struct PipState(Mutex<Option<PipSaved>>);

#[cfg(desktop)]
fn window_err(err: impl std::fmt::Display) -> String {
    format!("Finestra non disponibile: {err}")
}

/// Su Hyprland una finestra in tiling ignora le richieste di ridimensionamento del client:
/// per il PiP va prima trasformata in floating e, all'uscita, riportata in tiling.
#[cfg(target_os = "linux")]
fn hyprland_signature() -> Option<String> {
    if let Ok(sig) = std::env::var("HYPRLAND_INSTANCE_SIGNATURE") {
        if !sig.is_empty() {
            return Some(sig);
        }
    }
    let runtime = std::env::var("XDG_RUNTIME_DIR").unwrap_or_else(|_| "/run/user/1000".into());
    std::fs::read_dir(PathBuf::from(runtime).join("hypr"))
        .ok()?
        .filter_map(|entry| entry.ok())
        .find(|entry| entry.path().is_dir())
        .and_then(|entry| entry.file_name().into_string().ok())
}

#[cfg(target_os = "linux")]
fn hyprland_client_floating() -> Option<bool> {
    let sig = hyprland_signature()?;
    let output = std::process::Command::new("hyprctl")
        .args(["-j", "clients"])
        .env("HYPRLAND_INSTANCE_SIGNATURE", sig)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let clients: serde_json::Value = serde_json::from_slice(&output.stdout).ok()?;
    let pid = std::process::id() as u64;
    clients
        .as_array()?
        .iter()
        .find(|client| client.get("pid").and_then(|v| v.as_u64()) == Some(pid))
        .and_then(|client| client.get("floating").and_then(|v| v.as_bool()))
}

#[cfg(target_os = "linux")]
fn hyprland_toggle_floating() -> bool {
    let Some(sig) = hyprland_signature() else {
        return false;
    };
    let pid = std::process::id();
    let script = format!(
        r#"local target=nil
local windows=hl.get_windows()
for i=1,#windows do
  if windows[i].pid=={pid} then target=windows[i] break end
end
if target then hl.dispatch(hl.dsp.window.float({{ action="toggle", window=target }})) end"#
    );
    if let Ok(output) = std::process::Command::new("hyprctl")
        .args(["eval", &script])
        .env("HYPRLAND_INSTANCE_SIGNATURE", &sig)
        .output()
    {
        if output.status.success() && !String::from_utf8_lossy(&output.stdout).starts_with("error") {
            return true;
        }
    }
    // Compatibilità con Hyprland precedente all'API Lua (dispatch classico).
    std::process::Command::new("hyprctl")
        .args(["dispatch", &format!("togglefloating pid:{pid}")])
        .env("HYPRLAND_INSTANCE_SIGNATURE", sig)
        .output()
        .map(|out| out.status.success() && !String::from_utf8_lossy(&out.stdout).starts_with("error"))
        .unwrap_or(false)
}

#[cfg(not(target_os = "linux"))]
fn hyprland_client_floating() -> Option<bool> {
    None
}

#[cfg(not(target_os = "linux"))]
fn hyprland_toggle_floating() -> bool {
    false
}

#[cfg(desktop)]
fn restore_window(window: &tauri::WebviewWindow, saved: &PipSaved) -> Result<(), String> {
    window.set_always_on_top(saved.always_on_top).map_err(window_err)?;
    window.set_decorations(saved.decorations).map_err(window_err)?;
    window.set_resizable(saved.resizable).map_err(window_err)?;
    window
        .set_min_size(Some(LogicalSize::new(PIP_MIN_WIDTH, PIP_MIN_HEIGHT)))
        .map_err(window_err)?;
    window.set_size(saved.size).map_err(window_err)?;
    window.set_position(saved.position).map_err(window_err)?;
    if saved.maximized {
        window.maximize().map_err(window_err)?;
    }
    Ok(())
}

/// Riduce la finestra principale a un mini-player senza bordi, sempre in primo piano,
/// nell'angolo in basso a destra del monitor corrente. La geometria precedente viene
/// conservata per essere ripristinata da `pip_exit`.
#[cfg(desktop)]
#[tauri::command]
fn pip_enter(app: tauri::AppHandle, state: tauri::State<PipState>) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(|_| "Stato PiP non disponibile.".to_string())?;
    if slot.is_some() {
        return Ok(());
    }
    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| "Finestra principale non trovata.".to_string())?;

    if window.is_fullscreen().map_err(window_err)? {
        window.set_fullscreen(false).map_err(window_err)?;
    }

    let saved = PipSaved {
        position: window.outer_position().map_err(window_err)?,
        size: window.inner_size().map_err(window_err)?,
        always_on_top: window.is_always_on_top().map_err(window_err)?,
        resizable: window.is_resizable().map_err(window_err)?,
        decorations: window.is_decorated().map_err(window_err)?,
        maximized: window.is_maximized().map_err(window_err)?,
        hyprland_floating: hyprland_client_floating(),
    };

    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());

    let (mon_x, mon_y, mon_w, mon_h) = if let Some(m) = &monitor {
        let scale = if m.scale_factor() > 0.0 { m.scale_factor() } else { 1.0 };
        (
            m.position().x as f64 / scale,
            m.position().y as f64 / scale,
            m.size().width as f64 / scale,
            m.size().height as f64 / scale,
        )
    } else {
        (0.0, 0.0, 1440.0, 900.0)
    };

    let margin = 24.0;
    let width = (mon_w * 0.24)
        .clamp(320.0, 480.0)
        .min((mon_w - margin * 2.0).max(260.0));
    let height = width * 9.0 / 16.0;
    // Un po' più di margine in basso per non finire sopra pannelli e dock di sistema.
    let x = mon_x + (mon_w - width - margin).max(0.0);
    let y = mon_y + (mon_h - height - 44.0).max(0.0);

    let entered = (|| -> Result<(), String> {
        if saved.maximized {
            window.unmaximize().map_err(window_err)?;
        }
        if saved.hyprland_floating == Some(false) && !hyprland_toggle_floating() {
            return Err("Impossibile attivare la finestra flottante per il PiP.".to_string());
        }
        window.set_min_size::<LogicalSize<f64>>(None).map_err(window_err)?;
        window.set_decorations(false).map_err(window_err)?;
        window.set_always_on_top(true).map_err(window_err)?;
        // Su Linux gli handle d'angolo devono poter ridimensionare la finestra
        // tramite il compositor: il blocco del resize resta solo sugli altri sistemi.
        #[cfg(not(target_os = "linux"))]
        window.set_resizable(true).map_err(window_err)?;
        window
            .set_size(LogicalSize::new(width, height))
            .map_err(window_err)?;
        window
            .set_position(LogicalPosition::new(x, y))
            .map_err(window_err)?;
        Ok(())
    })();

    match entered {
        Ok(()) => {
            *slot = Some(saved.clone());

            // Il compositor può applicare il floating in modo asincrono e la
            // finestra GTK può riportare la vecchia geometria per un istante:
            // si riprova finché la dimensione richiesta non è stata recepita.
            let app_handle = app.clone();
            std::thread::spawn(move || {
                for _ in 0..8 {
                    std::thread::sleep(Duration::from_millis(90));
                    let active = app_handle
                        .state::<PipState>()
                        .0
                        .lock()
                        .map(|guard| guard.is_some())
                        .unwrap_or(false);
                    if !active {
                        return;
                    }
                    let Some(win) = app_handle.get_webview_window(MAIN_WINDOW) else {
                        return;
                    };
                    let scale = win.scale_factor().unwrap_or(1.0).max(1.0);
                    let matches = win
                        .inner_size()
                        .map(|size| {
                            (size.width as f64 / scale - width).abs() <= 3.0
                                && (size.height as f64 / scale - height).abs() <= 3.0
                        })
                        .unwrap_or(false);
                    let _ = win.set_size(LogicalSize::new(width, height));
                    let _ = win.set_position(LogicalPosition::new(x, y));
                    if matches {
                        return;
                    }
                }
            });
            #[cfg(not(target_os = "linux"))]
            window.set_resizable(false).map_err(window_err)?;
            Ok(())
        }
        Err(err) => {
            if saved.hyprland_floating == Some(false) {
                let _ = hyprland_toggle_floating();
            }
            let _ = restore_window(&window, &saved);
            Err(err)
        }
    }
}

#[cfg(mobile)]
#[tauri::command]
fn pip_enter(_app: tauri::AppHandle, _state: tauri::State<PipState>) -> Result<(), String> {
    Err("Il mini-player PiP è disponibile solo sulle versioni desktop.".into())
}

#[cfg(mobile)]
#[tauri::command]
fn pip_exit(_app: tauri::AppHandle, _state: tauri::State<PipState>) -> Result<(), String> {
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ResolvedStream {
    url: String,
    title: Option<String>,
    user_agent: Option<String>,
    headers: std::collections::BTreeMap<String, String>,
}

fn is_direct_media_url(url: &reqwest::Url) -> bool {
    let path = url.path().to_ascii_lowercase();
    [".m3u8", ".mpd", ".mp4", ".m4v", ".webm", ".mkv", ".ts", ".flv", ".mov"]
        .iter()
        .any(|ext| path.ends_with(ext))
}

fn string_headers(value: Option<&serde_json::Value>) -> std::collections::BTreeMap<String, String> {
    let mut out = std::collections::BTreeMap::new();
    if let Some(map) = value.and_then(|v| v.as_object()) {
        for (k, v) in map {
            if let Some(text) = v.as_str() {
                out.insert(k.clone(), text.to_string());
            }
        }
    }
    out
}

const BROWSER_UA: &str =
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

/// Cerca nel testo di una pagina i link a flussi video (m3u8, mpd, mp4...).
fn scan_media_links(html: &str, base: &reqwest::Url) -> Vec<reqwest::Url> {
    let text = html.replace("\\/", "/").replace("&amp;", "&").replace("\\u0026", "&");
    let mut found: Vec<reqwest::Url> = Vec::new();
    for token in text.split(|c: char| matches!(c, '"' | '\'' | '<' | '>' | '(' | ')' | '\\') || c.is_whitespace()) {
        let lower = token.to_ascii_lowercase();
        let path = lower.split(['?', '#']).next().unwrap_or("");
        let is_media = [".m3u8", ".mpd", ".mp4", ".webm", ".m4v"].iter().any(|e| path.ends_with(e));
        if !is_media || token.starts_with("data:") {
            continue;
        }
        if let Ok(u) = base.join(token) {
            if matches!(u.scheme(), "http" | "https") && !found.contains(&u) {
                found.push(u);
            }
        }
    }
    // Prima gli stream adattivi (m3u8/mpd), poi i file diretti.
    found.sort_by_key(|u| {
        let p = u.path().to_ascii_lowercase();
        if p.ends_with(".m3u8") { 0 } else if p.ends_with(".mpd") { 1 } else { 2 }
    });
    found
}

fn iframe_sources(html: &str, base: &reqwest::Url) -> Vec<reqwest::Url> {
    let lower = html.to_ascii_lowercase();
    let mut out = Vec::new();
    let mut from = 0;
    while let Some(i) = lower[from..].find("<iframe") {
        let start = from + i;
        let end = lower[start..].find('>').map(|e| start + e).unwrap_or(lower.len());
        let tag = &html[start..end];
        if let Some(k) = tag.to_ascii_lowercase().find("src=") {
            let rest = &tag[k + 4..];
            let quote = rest.chars().next().filter(|c| matches!(c, '"' | '\''));
            let val = match quote {
                Some(q) => rest[1..].split(q).next().unwrap_or(""),
                None => rest.split_whitespace().next().unwrap_or(""),
            };
            if let Ok(u) = base.join(&val.replace("&amp;", "&")) {
                if matches!(u.scheme(), "http" | "https") && out.len() < 3 {
                    out.push(u);
                }
            }
        }
        from = end;
    }
    out
}

/// Senza yt-dlp: legge la pagina (e i suoi iframe) e cerca il flusso video incorporato.
async fn resolve_from_page(http: &reqwest::Client, page: &reqwest::Url) -> Result<ResolvedStream, String> {
    async fn fetch(http: &reqwest::Client, url: &reqwest::Url, referer: &str) -> Result<String, String> {
        let resp = http
            .get(url.clone())
            .header("User-Agent", BROWSER_UA)
            .header("Referer", referer)
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(|e| format!("Pagina non raggiungibile: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("La pagina ha risposto con errore {}.", resp.status().as_u16()));
        }
        let bytes = resp.bytes().await.map_err(|e| format!("Pagina interrotta: {e}"))?;
        Ok(String::from_utf8_lossy(&bytes[..bytes.len().min(4 * 1024 * 1024)]).to_string())
    }
    let origin = page.origin().ascii_serialization();
    let referer = format!("{origin}/");
    let html = fetch(http, page, &referer).await?;
    let mut candidates = vec![(page.clone(), scan_media_links(&html, page))];
    if candidates[0].1.is_empty() {
        for frame in iframe_sources(&html, page) {
            if let Ok(body) = fetch(http, &frame, page.as_str()).await {
                let links = scan_media_links(&body, &frame);
                if !links.is_empty() {
                    candidates.push((frame, links));
                    break;
                }
            }
        }
    }
    for (origin_page, links) in candidates {
        if let Some(link) = links.into_iter().next() {
            let ref_url = if &origin_page == page { referer.clone() } else { page.to_string() };
            let mut headers = std::collections::BTreeMap::new();
            headers.insert("Referer".to_string(), ref_url);
            let title = html
                .to_ascii_lowercase()
                .find("<title>")
                .and_then(|i| html[i + 7..].split("</title>").next().map(|t| t.trim().to_string()))
                .filter(|t| !t.is_empty() && t.len() < 120);
            return Ok(ResolvedStream {
                url: link.to_string(),
                title,
                user_agent: Some(BROWSER_UA.to_string()),
                headers,
            });
        }
    }
    Err("Non trovo un video riproducibile in questa pagina. Prova con il link diretto dello stream (m3u8, mpd, mp4).".to_string())
}

fn ytdlp_local_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    let name = if cfg!(windows) { "yt-dlp.exe" } else { "yt-dlp" };
    store::data_dir(app).ok().map(|d| d.join("bin").join(name))
}

/// Scarica yt-dlp nella cartella dati dell'app, se manca (solo desktop).
async fn ensure_ytdlp(app: &tauri::AppHandle, http: &reqwest::Client) -> Option<PathBuf> {
    if std::process::Command::new("yt-dlp")
        .arg("--version")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
    {
        return Some(PathBuf::from("yt-dlp"));
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, http);
        return None;
    }
    #[cfg(desktop)]
    {
        let local = ytdlp_local_path(app)?;
        if local.exists() {
            return Some(local);
        }
        let asset = if cfg!(target_os = "macos") {
            "yt-dlp_macos"
        } else if cfg!(target_os = "linux") && cfg!(target_arch = "aarch64") {
            "yt-dlp_linux_aarch64"
        } else if cfg!(target_os = "linux") {
            "yt-dlp_linux"
        } else {
            "yt-dlp.exe"
        };
        let url = format!("https://github.com/yt-dlp/yt-dlp/releases/latest/download/{asset}");
        let bytes = http.get(url).timeout(Duration::from_secs(180)).send().await.ok()?.bytes().await.ok()?;
        if bytes.len() < 1_000_000 {
            return None;
        }
        std::fs::create_dir_all(local.parent()?).ok()?;
        std::fs::write(&local, &bytes).ok()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&local, std::fs::Permissions::from_mode(0o755)).ok()?;
        }
        Some(local)
    }
}

fn resolve_with_ytdlp(bin: &std::path::Path, url: &str) -> Result<ResolvedStream, String> {
    let output = std::process::Command::new(bin)
        .args([
            "--dump-single-json",
            "--no-playlist",
            "--no-warnings",
            "--no-progress",
            "--socket-timeout",
            "15",
            "--",
            url,
        ])
        .output()
        .map_err(|_| "yt-dlp non è installato o non è eseguibile: incolla un link diretto (m3u8, mpd, mp4).".to_string())?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        let line = err.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("estrazione non riuscita");
        return Err(format!("yt-dlp non riesce a estrarre lo stream: {}", line.trim().trim_start_matches("ERROR: ")));
    }
    let info: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| "Risposta di yt-dlp non valida.".to_string())?;
    let formats = info
        .get("formats")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut chosen: Option<(String, Option<&serde_json::Value>)> = None;
    // Prefer a single progressive/HLS format with both video and audio so mpv
    // can open it with one URI.
    for f in formats.iter().rev() {
        let Some(u) = f.get("url").and_then(|v| v.as_str()).filter(|u| !u.is_empty()) else { continue };
        let proto = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
        if proto == "mhtml" {
            continue;
        }
        let has_video = f.get("vcodec").and_then(|v| v.as_str()).is_some_and(|c| c != "none");
        let has_audio = f.get("acodec").and_then(|v| v.as_str()).is_some_and(|c| c != "none");
        if has_video && has_audio {
            chosen = Some((u.to_string(), Some(f)));
            break;
        }
    }
    if chosen.is_none() {
        for f in formats.iter().rev() {
            let Some(u) = f.get("url").and_then(|v| v.as_str()).filter(|u| !u.is_empty()) else { continue };
            let proto = f.get("protocol").and_then(|v| v.as_str()).unwrap_or("");
            let has_video = f.get("vcodec").and_then(|v| v.as_str()).is_some_and(|c| c != "none");
            if proto != "mhtml" && has_video {
                chosen = Some((u.to_string(), Some(f)));
                break;
            }
        }
    }
    let (direct, format) = match chosen {
        Some(found) => found,
        None => {
            let direct = info
                .get("url")
                .and_then(|v| v.as_str())
                .filter(|u| !u.is_empty())
                .ok_or_else(|| "Nessun formato video riproducibile trovato nel link.".to_string())?;
            (direct.to_string(), None)
        }
    };
    let mut headers = string_headers(format.and_then(|f| f.get("http_headers")));
    if headers.is_empty() {
        headers = string_headers(info.get("http_headers"));
    }
    let user_agent = headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("user-agent"))
        .map(|(_, v)| v.clone());
    Ok(ResolvedStream {
        url: direct,
        title: info.get("title").and_then(|v| v.as_str()).map(str::to_string),
        user_agent,
        headers,
    })
}

#[tauri::command]
async fn resolve_stream(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    url: String,
) -> Result<ResolvedStream, String> {
    let url = url.trim().to_string();
    if url.is_empty() {
        return Err("Inserisci il link di uno stream.".to_string());
    }
    let parsed = reqwest::Url::parse(&url).map_err(|_| "Link non valido: serve un indirizzo http o https.".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("Sono supportati solo link http o https.".to_string());
    }
    if is_direct_media_url(&parsed) {
        return Ok(ResolvedStream {
            url,
            title: None,
            user_agent: None,
            headers: Default::default(),
        });
    }
    let http = state.http.clone();
    if let Some(bin) = ensure_ytdlp(&app, &http).await {
        let target = url.clone();
        let res = tauri::async_runtime::spawn_blocking(move || resolve_with_ytdlp(&bin, &target))
            .await
            .map_err(|e| format!("Estrazione interrotta: {e}"))?;
        if let Ok(found) = res {
            return Ok(found);
        }
    }
    resolve_from_page(&http, &parsed).await
}

/// Ripristina posizione, dimensioni e stile della finestra precedenti al PiP.
#[cfg(desktop)]
#[tauri::command]
fn pip_exit(app: tauri::AppHandle, state: tauri::State<PipState>) -> Result<(), String> {
    let saved = {
        let mut slot = state.0.lock().map_err(|_| "Stato PiP non disponibile.".to_string())?;
        slot.take()
    };
    let Some(saved) = saved else {
        return Ok(());
    };
    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| "Finestra principale non trovata.".to_string())?;
    let restored = restore_window(&window, &saved);
    if saved.hyprland_floating == Some(false) {
        hyprland_toggle_floating();
    }
    restored
}


const UPDATE_REPO_PAGE: &str = "https://github.com/MatteoRomano7/MedusaVision";
const UPDATE_RELEASES_PREFIX: &str = "https://github.com/MatteoRomano7/MedusaVision/releases";
const UPDATE_API_LATEST: &str =
    "https://api.github.com/repos/MatteoRomano7/MedusaVision/releases/latest";

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    current_version: String,
    latest_version: String,
    has_update: bool,
    release_name: String,
    published_at: Option<String>,
    notes: String,
    html_url: String,
    asset_name: Option<String>,
    asset_url: Option<String>,
    asset_size: Option<u64>,
}

struct PickedAsset {
    name: String,
    url: String,
    size: Option<u64>,
}

struct AppVersion {
    nums: Vec<u64>,
    pre: Option<String>,
}

fn parse_app_version(raw: &str) -> Option<AppVersion> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let clean = clean.split('+').next().unwrap_or(clean);
    let (core, pre) = match clean.split_once('-') {
        Some((core, pre)) if !pre.is_empty() => (core, Some(pre.to_string())),
        Some((core, _)) => (core, None),
        None => (clean, None),
    };
    if core.is_empty() {
        return None;
    }
    let mut nums = Vec::new();
    for part in core.split('.') {
        nums.push(part.parse::<u64>().ok()?);
    }
    Some(AppVersion { nums, pre })
}

fn version_cmp(a: &AppVersion, b: &AppVersion) -> std::cmp::Ordering {
    let len = a.nums.len().max(b.nums.len());
    for i in 0..len {
        let left = a.nums.get(i).copied().unwrap_or(0);
        let right = b.nums.get(i).copied().unwrap_or(0);
        let ord = left.cmp(&right);
        if ord != std::cmp::Ordering::Equal {
            return ord;
        }
    }
    match (&a.pre, &b.pre) {
        (None, None) => std::cmp::Ordering::Equal,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (Some(_), None) => std::cmp::Ordering::Less,
        (Some(left), Some(right)) => left.cmp(right),
    }
}

fn is_newer_version(latest: &str, current: &str) -> bool {
    match (parse_app_version(latest), parse_app_version(current)) {
        (Some(latest), Some(current)) => version_cmp(&latest, &current) == std::cmp::Ordering::Greater,
        _ => latest.trim_start_matches(['v', 'V']) != current.trim_start_matches(['v', 'V']),
    }
}

fn pick_platform_asset(assets: &[serde_json::Value]) -> Option<PickedAsset> {
    let os_tokens: &[&str] = if cfg!(target_os = "macos") {
        &["macos", "darwin", "osx"]
    } else if cfg!(target_os = "linux") {
        &["linux"]
    } else if cfg!(target_os = "windows") {
        &["windows", "win64", "win32"]
    } else if cfg!(target_os = "android") {
        &["android"]
    } else {
        &[]
    };
    let arch_tokens: &[&str] = if cfg!(target_arch = "aarch64") {
        &["arm64", "aarch64"]
    } else if cfg!(target_arch = "x86_64") {
        &["x86_64", "amd64", "x64"]
    } else if cfg!(target_arch = "x86") {
        &["i686", "x86"]
    } else {
        &[]
    };
    let all_arch_tokens = ["arm64", "aarch64", "x86_64", "amd64", "x64", "i686", "x86", "universal"];
    let mut fallback: Option<PickedAsset> = None;

    for asset in assets {
        let Some(name) = asset.get("name").and_then(|v| v.as_str()) else { continue };
        let Some(url) = asset.get("browser_download_url").and_then(|v| v.as_str()) else { continue };
        let lower = name.to_ascii_lowercase();
        if lower.ends_with(".sha256") {
            continue;
        }
        if !os_tokens.iter().any(|token| lower.contains(token)) {
            continue;
        }
        let item = PickedAsset {
            name: name.to_string(),
            url: url.to_string(),
            size: asset.get("size").and_then(|v| v.as_u64()),
        };
        if arch_tokens.iter().any(|token| lower.contains(token)) {
            return Some(item);
        }
        if lower.contains("universal") && fallback.is_none() {
            fallback = Some(item);
        } else if fallback.is_none() && !all_arch_tokens.iter().any(|token| lower.contains(token)) {
            fallback = Some(item);
        }
    }
    fallback
}

fn github_request_error(status: reqwest::StatusCode, body: &str) -> String {
    let message = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v.get("message").and_then(|m| m.as_str()).map(str::to_string))
        .unwrap_or_default();
    if status == reqwest::StatusCode::NOT_FOUND {
        return "Nessuna release pubblicata su GitHub per MedusaVision.".to_string();
    }
    if status == reqwest::StatusCode::FORBIDDEN && message.to_ascii_lowercase().contains("rate limit") {
        return "GitHub ha limitato temporaneamente le richieste: riprova tra qualche minuto.".to_string();
    }
    if message.is_empty() {
        format!("GitHub ha risposto con errore {} ({status}).", status.as_u16())
    } else {
        format!("GitHub non ha restituito la release: {message}")
    }
}

async fn fetch_latest_update(http: &reqwest::Client) -> Result<UpdateInfo, String> {
    let response = http
        .get(UPDATE_API_LATEST)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| format!("Impossibile contattare GitHub: {e}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| format!("Risposta di GitHub non leggibile: {e}"))?;
    if !status.is_success() {
        return Err(github_request_error(status, &body));
    }
    let json: serde_json::Value =
        serde_json::from_str(&body).map_err(|_| "Risposta di GitHub non valida.".to_string())?;
    let tag = json
        .get("tag_name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|tag| !tag.is_empty())
        .ok_or_else(|| "La release su GitHub non indica una versione.".to_string())?;
    let latest_version = tag.trim_start_matches(['v', 'V']).to_string();
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let assets = json
        .get("assets")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let picked = pick_platform_asset(&assets);
    let release_name = json
        .get("name")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .unwrap_or(tag)
        .to_string();
    let notes = json
        .get("body")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .chars()
        .take(4000)
        .collect::<String>();
    let html_url = json
        .get("html_url")
        .and_then(|v| v.as_str())
        .filter(|url| url.starts_with(UPDATE_RELEASES_PREFIX))
        .map(str::to_string)
        .unwrap_or_else(|| format!("{UPDATE_REPO_PAGE}/releases/latest"));
    Ok(UpdateInfo {
        has_update: is_newer_version(&latest_version, &current_version),
        current_version,
        latest_version,
        release_name,
        published_at: json.get("published_at").and_then(|v| v.as_str()).map(str::to_string),
        notes,
        html_url,
        asset_name: picked.as_ref().map(|a| a.name.clone()),
        asset_url: picked.as_ref().map(|a| a.url.clone()),
        asset_size: picked.as_ref().and_then(|a| a.size),
    })
}

#[tauri::command]
async fn check_update(state: tauri::State<'_, AppState>) -> Result<UpdateInfo, String> {
    let http = state.http.clone();
    fetch_latest_update(&http).await
}

fn safe_download_name(raw: &str) -> String {
    let safe: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if safe.is_empty() {
        "medusavision-update".to_string()
    } else {
        safe
    }
}

/* --------------------------- Download offline --------------------------- */

const MAX_DOWNLOAD_BYTES: u64 = 8 * 1024 * 1024 * 1024;

fn downloads_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = store::data_dir(app)?.join("downloads");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Impossibile preparare la cartella dei download: {e}"))?;
    Ok(dir)
}

fn downloads_index(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(downloads_dir(app)?.join("index.json"))
}

fn load_downloads(app: &tauri::AppHandle, state: &AppState) -> Vec<DownloadItem> {
    let mut guard = match state.downloads.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    if let Some(list) = guard.as_ref() {
        return list.clone();
    }
    let mut list: Vec<DownloadItem> = match downloads_index(app) {
        Ok(p) => store::read_json(p),
        Err(_) => Vec::new(),
    };
    // Un download rimasto "in corso" dopo la chiusura dell'app non può riprendere.
    for d in list.iter_mut() {
        if d.status == "downloading" {
            d.status = "error".into();
            d.error = Some("Download interrotto.".into());
        }
    }
    *guard = Some(list.clone());
    list
}

fn persist_downloads(app: &tauri::AppHandle, list: &[DownloadItem]) {
    if let Ok(path) = downloads_index(app) {
        let _ = store::write_json(path, &list.to_vec());
    }
}

fn download_ext(url: &str) -> &'static str {
    let path = url.split('?').next().unwrap_or(url);
    let ext = path.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "mp4" => "mp4",
        "mkv" => "mkv",
        "webm" => "webm",
        "mov" => "mov",
        "m4v" => "m4v",
        "ts" => "ts",
        "avi" => "avi",
        _ => "mp4",
    }
}

fn download_is_cancelled(app: &tauri::AppHandle, id: &str) -> bool {
    let state = app.state::<AppState>();
    let cancelled = match state.download_cancel.lock() {
        Ok(g) => g.contains(id),
        Err(p) => p.into_inner().contains(id),
    };
    cancelled
}

fn finish_download(app: &tauri::AppHandle, id: &str, result: Result<u64, String>) {
    let state = app.state::<AppState>();
    let cancelled = match state.download_cancel.lock() {
        Ok(mut g) => g.remove(id),
        Err(p) => p.into_inner().remove(id),
    };
    let mut guard = match state.downloads.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    let Some(list) = guard.as_mut() else { return };
    if cancelled {
        if let Some(pos) = list.iter().position(|d| d.id == id) {
            let rec = list.remove(pos);
            if !rec.path.is_empty() {
                let _ = std::fs::remove_file(&rec.path);
            }
        }
        persist_downloads(app, list);
        return;
    }
    if let Some(rec) = list.iter_mut().find(|d| d.id == id) {
        match result {
            Ok(size) => {
                rec.size = size;
                rec.received = size;
                rec.status = "done".into();
                rec.error = None;
            }
            Err(e) => {
                rec.status = "error".into();
                rec.error = Some(e);
            }
        }
    }
    persist_downloads(app, list);
}

async fn stream_to_file(
    app: tauri::AppHandle,
    http: reqwest::Client,
    url: String,
    target: PathBuf,
    id: String,
) -> Result<u64, String> {
    use std::io::Write;
    let mut response = http
        .get(&url)
        .timeout(Duration::from_secs(6 * 3600))
        .send()
        .await
        .map_err(|e| format!("Download non riuscito: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("Il server ha rifiutato il download ({status})."));
    }
    if let Some(len) = response.content_length() {
        if len > MAX_DOWNLOAD_BYTES {
            return Err("Il file è troppo grande per il download offline (oltre 8 GB).".into());
        }
        let state = app.state::<AppState>();
        let mut guard = match state.downloads.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some(list) = guard.as_mut() {
            if let Some(rec) = list.iter_mut().find(|d| d.id == id) {
                rec.total = Some(len);
            }
        }
    }
    let mut file = std::fs::File::create(&target)
        .map_err(|e| format!("Impossibile creare il file: {e}"))?;
    let mut received: u64 = 0;
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Download interrotto: {e}"))?
    {
        received += chunk.len() as u64;
        if download_is_cancelled(&app, &id) {
            return Err("Download annullato.".into());
        }
        if received > MAX_DOWNLOAD_BYTES {
            return Err("Il file è troppo grande per il download offline (oltre 8 GB).".into());
        }
        file.write_all(&chunk)
            .map_err(|e| format!("Impossibile salvare il file: {e}"))?;
        let state = app.state::<AppState>();
        let mut guard = match state.downloads.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some(list) = guard.as_mut() {
            if let Some(rec) = list.iter_mut().find(|d| d.id == id) {
                rec.received = received;
            }
        }
    }
    file.flush()
        .map_err(|e| format!("Impossibile salvare il file: {e}"))?;
    if received == 0 {
        return Err("Il server ha restituito un file vuoto.".into());
    }
    Ok(received)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn download_start(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    profile_id: String,
    id: String,
    kind: String,
    name: String,
    logo: Option<String>,
    subtitle: Option<String>,
    series_id: Option<String>,
    season: Option<i64>,
    episode: Option<i64>,
    episode_id: Option<String>,
) -> Result<DownloadItem, String> {
    let profile = read_profiles(&app)
        .into_iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| "Profilo non trovato.".to_string())?;

    let existing = load_downloads(&app, &state);
    if let Some(rec) = existing.iter().find(|d| d.id == id) {
        match rec.status.as_str() {
            "downloading" => return Err("Download già in corso.".into()),
            "done" if std::path::Path::new(&rec.path).exists() => {
                return Err("Questo contenuto è già disponibile offline.".into())
            }
            _ => {}
        }
    }

    let http = state.http.clone();
    let url = if kind == "movie" {
        let pl = match playlist_path(&app, &profile_id) {
            Ok(path) => store::read_json::<Playlist>(path),
            Err(e) => return Err(e),
        };
        pl.movies
            .iter()
            .find(|m| m.id == id)
            .and_then(|m| m.url.clone())
            .filter(|u| !u.is_empty())
            .ok_or_else(|| "Stream non disponibile per questo film.".to_string())?
    } else if kind == "episode" {
        if profile.kind != "xtream" {
            return Err("Gli episodi sono scaricabili solo con i profili Xtream Codes.".into());
        }
        let sid = series_id
            .clone()
            .ok_or_else(|| "Serie non valida.".to_string())?;
        let secret = store::get_secret(&app, &profile_id)?;
        let detail = xtream::fetch_series_info(&http, &profile, &secret, &sid, &name).await?;
        let mut found: Option<String> = None;
        'seasons: for s in &detail.seasons {
            for e in &s.episodes {
                let same_id = episode_id.as_deref().map(|x| x == e.id).unwrap_or(false);
                let same_ep = season == Some(e.season) && episode == Some(e.episode);
                if same_id || same_ep {
                    found = Some(e.url.clone());
                    break 'seasons;
                }
            }
        }
        found
            .filter(|u| !u.is_empty())
            .ok_or_else(|| "Episodio non disponibile per il download.".to_string())?
    } else {
        return Err("Tipo di contenuto non scaricabile.".into());
    };

    {
        let mut cancel = match state.download_cancel.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        cancel.remove(&id);
    }
    let dir = downloads_dir(&app)?;
    let target = dir.join(format!("{}.{}", safe_download_name(&id), download_ext(&url)));
    let _ = std::fs::remove_file(&target);
    let created_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);
    let record = DownloadItem {
        id: id.clone(),
        kind,
        name,
        subtitle,
        logo,
        series_id,
        season,
        episode,
        episode_id,
        path: target.to_string_lossy().to_string(),
        size: 0,
        received: 0,
        total: None,
        status: "downloading".into(),
        error: None,
        created_at,
    };

    {
        let mut guard = match state.downloads.lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };
        if let Some(list) = guard.as_mut() {
            list.retain(|d| d.id != id);
            list.insert(0, record.clone());
            persist_downloads(&app, list);
        }
    }

    let app2 = app.clone();
    let id2 = id.clone();
    let target2 = target.clone();
    tauri::async_runtime::spawn(async move {
        let res = stream_to_file(app2.clone(), http, url, target2.clone(), id2.clone()).await;
        if res.is_err() {
            let _ = std::fs::remove_file(&target2);
        }
        finish_download(&app2, &id2, res);
    });
    Ok(record)
}

#[tauri::command]
fn downloads_list(app: tauri::AppHandle, state: tauri::State<'_, AppState>) -> Vec<DownloadItem> {
    load_downloads(&app, &state)
}

#[tauri::command]
fn download_remove(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<Vec<DownloadItem>, String> {
    let _ = load_downloads(&app, &state);
    let mut guard = match state.downloads.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    let Some(list) = guard.as_mut() else {
        return Ok(Vec::new());
    };
    if let Some(pos) = list.iter().position(|d| d.id == id) {
        let rec = list.remove(pos);
        if rec.status == "downloading" {
            drop(guard);
            if let Ok(mut cancel) = state.download_cancel.lock() {
                cancel.insert(id.clone());
            }
            if !rec.path.is_empty() {
                let _ = std::fs::remove_file(&rec.path);
            }
            let mut guard2 = match state.downloads.lock() {
                Ok(g) => g,
                Err(p) => p.into_inner(),
            };
            if let Some(list2) = guard2.as_mut() {
                if let Some(p2) = list2.iter().position(|d| d.id == id) {
                    let r2 = list2.remove(p2);
                    if !r2.path.is_empty() {
                        let _ = std::fs::remove_file(&r2.path);
                    }
                }
                persist_downloads(&app, list2);
                return Ok(list2.clone());
            }
            return Ok(Vec::new());
        }
        if !rec.path.is_empty() {
            let _ = std::fs::remove_file(&rec.path);
        }
    }
    persist_downloads(&app, list);
    Ok(list.clone())
}

async fn fetch_update_file(
    http: &reqwest::Client,
    dir: &std::path::Path,
) -> Result<(PathBuf, UpdateInfo), String> {
    let info = fetch_latest_update(http).await?;
    if !info.has_update {
        return Err(format!("La versione {} è già la più recente.", info.current_version));
    }
    let asset_name = info
        .asset_name
        .clone()
        .ok_or_else(|| "La release più recente non contiene un file per questo sistema.".to_string())?;
    let asset_url = info
        .asset_url
        .clone()
        .ok_or_else(|| "La release più recente non contiene un file per questo sistema.".to_string())?;
    let response = http
        .get(&asset_url)
        .timeout(Duration::from_secs(600))
        .send()
        .await
        .map_err(|e| format!("Download non riuscito: {e}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!("GitHub non ha consentito il download del file ({status})."));
    }
    if response.content_length().is_some_and(|size| size > 512 * 1024 * 1024) {
        return Err("Il file di aggiornamento è troppo grande per il download automatico.".to_string());
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Download interrotto: {e}"))?;
    if bytes.len() > 512 * 1024 * 1024 {
        return Err("Il file di aggiornamento è troppo grande per il download automatico.".to_string());
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("Impossibile preparare la cartella di download: {e}"))?;
    let target = dir.join(safe_download_name(&asset_name));
    std::fs::write(&target, &bytes).map_err(|e| format!("Impossibile salvare il file scaricato: {e}"))?;
    Ok((target, info))
}

#[tauri::command]
async fn download_update(app: tauri::AppHandle, state: tauri::State<'_, AppState>) -> Result<String, String> {
    let http = state.http.clone();
    let downloads = app
        .path()
        .download_dir()
        .map_err(|_| "Cartella Download non disponibile.".to_string())?;
    let (target, _) = fetch_update_file(&http, &downloads).await?;
    Ok(target.to_string_lossy().to_string())
}

/// Scarica e installa l'ultima release. Su macOS e Linux sostituisce l'app e la riapre;
/// su Android apre l'installer di sistema con l'APK scaricato.
/// Risponde "restart" (l'app si chiude da sola), "installer" o "permission" (Android).
#[tauri::command]
async fn install_update(app: tauri::AppHandle, state: tauri::State<'_, AppState>) -> Result<String, String> {
    let http = state.http.clone();

    #[cfg(target_os = "android")]
    {
        let dir = app
            .path()
            .cache_dir()
            .map_err(|_| "Cartella temporanea non disponibile.".to_string())?
            .join("update");
        let _ = std::fs::remove_dir_all(&dir);
        let (apk, _) = fetch_update_file(&http, &dir).await?;
        let path = apk.to_string_lossy().to_string();
        let window = app
            .get_webview_window(MAIN_WINDOW)
            .ok_or_else(|| "Finestra principale non disponibile.".to_string())?;
        let (tx, rx) = std::sync::mpsc::channel::<bool>();
        window
            .with_webview(move |webview| {
                let _ = webview.jni_handle().exec(move |env, activity, _webview| {
                    let mut ok = false;
                    if let Ok(arg) = env.new_string(path) {
                        if let Ok(v) = env.call_method(
                            activity,
                            "installApk",
                            "(Ljava/lang/String;)Z",
                            &[jni::objects::JValue::Object(&arg)],
                        ) {
                            ok = v.z().unwrap_or(false);
                        }
                    }
                    let _ = tx.send(ok);
                });
            })
            .map_err(|e| format!("Impossibile avviare l'installazione: {e}"))?;
        let launched = rx.recv_timeout(Duration::from_secs(5)).unwrap_or(false);
        return Ok(if launched { "installer" } else { "permission" }.to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let work = std::env::temp_dir().join(format!("medusavision-update-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&work);
        let (setup, _) = fetch_update_file(&http, &work).await?;
        if setup.extension().map(|e| !e.eq_ignore_ascii_case("exe")).unwrap_or(true) {
            return Err("Il file scaricato non è un installer di Windows.".to_string());
        }
        // L'installer NSIS chiude l'app in esecuzione, aggiorna sul posto e la riavvia.
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        std::process::Command::new(&setup)
            .args(["/P", "/R"])
            .creation_flags(DETACHED_PROCESS)
            .spawn()
            .map_err(|e| format!("Impossibile avviare l'installer: {e}"))?;
        app.exit(0);
        return Ok("restart".to_string());
    }

    #[cfg(all(desktop, not(any(target_os = "macos", target_os = "linux", target_os = "windows"))))]
    {
        let _ = (&app, &http);
        return Err("L'installazione automatica non è disponibile su questo sistema.".to_string());
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    {
        use std::process::{Command, Stdio};
        let exe = std::env::current_exe().map_err(|e| format!("Percorso app non disponibile: {e}"))?;
        let work = std::env::temp_dir().join(format!("medusavision-update-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&work);
        let target: PathBuf;
        let script: &str;
        let staged: PathBuf;

        #[cfg(target_os = "macos")]
        {
            let bundle = exe
                .ancestors()
                .find(|p| p.extension().map(|e| e == "app").unwrap_or(false))
                .map(|p| p.to_path_buf())
                .ok_or_else(|| "L'app non è in un pacchetto .app: aggiorna manualmente.".to_string())?;
            let (dmg, _) = fetch_update_file(&http, &work).await?;
            let mount = work.join("mnt");
            staged = work.join("MedusaVision.app");
            std::fs::create_dir_all(&mount).map_err(|e| format!("Cartella temporanea non creata: {e}"))?;
            let attach = Command::new("hdiutil")
                .args(["attach", "-nobrowse", "-readonly", "-noverify", "-mountpoint"])
                .arg(&mount)
                .arg(&dmg)
                .output()
                .map_err(|e| format!("Impossibile aprire il DMG: {e}"))?;
            if !attach.status.success() {
                return Err("Il DMG scaricato non si apre.".to_string());
            }
            let found = std::fs::read_dir(&mount)
                .ok()
                .and_then(|rd| rd.flatten().map(|e| e.path()).find(|p| p.extension().map(|e| e == "app").unwrap_or(false)));
            let copied = match &found {
                Some(src) => Command::new("ditto").arg(src).arg(&staged).status().map(|s| s.success()).unwrap_or(false),
                None => false,
            };
            let _ = Command::new("hdiutil").args(["detach", "-force"]).arg(&mount).status();
            let _ = std::fs::remove_file(&dmg);
            if !copied {
                return Err("Il DMG non contiene l'app o la copia è fallita.".to_string());
            }
            let writable = bundle
                .parent()
                .map(|d| {
                    let probe = d.join(".medusavision-write-test");
                    let ok = std::fs::write(&probe, b"").is_ok();
                    let _ = std::fs::remove_file(&probe);
                    ok
                })
                .unwrap_or(false);
            target = if writable { bundle } else { PathBuf::from("/Applications/MedusaVision.app") };
            script = r#"while kill -0 "$1" 2>/dev/null; do sleep 0.3; done; rm -rf "$3" && ditto "$2" "$3" && xattr -cr "$3"; rm -rf "$4"; open "$3""#;
        }

        #[cfg(target_os = "linux")]
        {
            let dir = exe.parent().ok_or_else(|| "Cartella dell'app non trovata.".to_string())?;
            let probe = dir.join(".medusavision-write-test");
            if std::fs::write(&probe, b"").is_err() {
                return Err("L'app si trova in una cartella protetta: scarica il pacchetto dalla release e sostituiscila a mano.".to_string());
            }
            let _ = std::fs::remove_file(&probe);
            let (tgz, _) = fetch_update_file(&http, &work).await?;
            let extract = work.join("x");
            std::fs::create_dir_all(&extract).map_err(|e| format!("Cartella temporanea non creata: {e}"))?;
            let ok = Command::new("tar")
                .arg("xzf")
                .arg(&tgz)
                .arg("-C")
                .arg(&extract)
                .arg("rommat-tv")
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            staged = extract.join("rommat-tv");
            if !ok || !staged.exists() {
                return Err("Il pacchetto scaricato non contiene l'app.".to_string());
            }
            target = exe.clone();
            script = r#"while kill -0 "$1" 2>/dev/null; do sleep 0.3; done; cp "$2" "$3.new" && chmod 755 "$3.new" && mv -f "$3.new" "$3"; rm -rf "$4"; exec "$3""#;
        }

        Command::new("sh")
            .arg("-c")
            .arg(script)
            .arg("sh")
            .arg(std::process::id().to_string())
            .arg(&staged)
            .arg(&target)
            .arg(&work)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Impossibile avviare l'installazione: {e}"))?;
        app.exit(0);
        Ok("restart".to_string())
    }
}

#[tauri::command]
fn open_release(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let _ = &app;
    let url = url.trim();
    if !url.starts_with(UPDATE_RELEASES_PREFIX) {
        return Err("Link alla release non valido.".to_string());
    }
    #[cfg(target_os = "android")]
    {
        let target = url.to_string();
        let window = app
            .get_webview_window(MAIN_WINDOW)
            .ok_or_else(|| "Finestra principale non disponibile.".to_string())?;
        window
            .with_webview(move |webview| {
                let _ = webview.jni_handle().exec(|env, activity, _webview| {
                    if let Ok(target) = env.new_string(target) {
                        let _ = env.call_method(
                            activity,
                            "openUrl",
                            "(Ljava/lang/String;)V",
                            &[jni::objects::JValue::Object(&target)],
                        );
                    }
                });
            })
            .map_err(|e| format!("Impossibile aprire il browser: {e}"))?;
        return Ok(());
    }
    #[cfg(desktop)]
    {
        #[cfg(target_os = "linux")]
        let status = std::process::Command::new("xdg-open").arg(url).status();
        #[cfg(target_os = "macos")]
        let status = std::process::Command::new("open").arg(url).status();
        #[cfg(target_os = "windows")]
        let status = std::process::Command::new("cmd").args(["/C", "start", "", url]).status();
        let status = status.map_err(|e| format!("Impossibile aprire il browser: {e}"))?;
        if !status.success() {
            return Err("Il browser non ha accettato il link alla release.".to_string());
        }
        Ok(())
    }
}

/// Chiude l'app: su Android termina l'Activity nativa, sul desktop esce dal ciclo eventi.
#[tauri::command]
fn quit_app(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let window = app
            .get_webview_window(MAIN_WINDOW)
            .ok_or_else(|| "Finestra principale non disponibile.".to_string())?;
        window
            .with_webview(|webview| {
                let _ = webview.jni_handle().exec(|env, activity, _webview| {
                    let _ = env.call_method(activity, "finish", "()V", &[]);
                });
            })
            .map_err(|e| format!("Impossibile chiudere l'app: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        app.exit(0);
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http = reqwest::Client::builder()
        .user_agent("MedusaVision/0.1 (Tauri)")
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .expect("client HTTP non inizializzato");

    tauri::Builder::default()
        .manage(AppState {
            http,
            xmltv_raw: Mutex::new(HashMap::new()),
            downloads: Mutex::new(None),
            download_cancel: Mutex::new(HashSet::new()),
        })
        .manage(PipState::default())
        .plugin(tauri_plugin_video::Builder::new().build())
        .setup(|_| {
            tauri_plugin_video::warm_up();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_profiles,
            save_profile,
            delete_profile,
            sync_profile,
            get_playlist,
            get_series_info,
            epg_channel,
            get_favorites,
            toggle_favorite,
            pip_enter,
            pip_exit,
            resolve_stream,
            check_update,
            download_update,
            install_update,
            download_start,
            downloads_list,
            download_remove,
            open_release,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di MedusaVision");
}

#[cfg(test)]
mod page_scan_tests {
    use super::*;

    #[test]
    fn finds_embedded_streams() {
        let base = reqwest::Url::parse("https://example.com/watch/1").unwrap();
        let html = r#"<video src="/v/a.mp4"></video><script>var f="https:\/\/cdn.x.com\/live\/index.m3u8?t=1&amp;k=2";</script><iframe src="/embed/9"></iframe>"#;
        let links = scan_media_links(html, &base);
        assert_eq!(links[0].as_str(), "https://cdn.x.com/live/index.m3u8?t=1&k=2");
        assert_eq!(links[1].as_str(), "https://example.com/v/a.mp4");
        assert_eq!(iframe_sources(html, &base)[0].as_str(), "https://example.com/embed/9");
    }
}
