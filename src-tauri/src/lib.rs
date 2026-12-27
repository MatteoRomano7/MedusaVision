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
use tauri::{LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize};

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

/// Ripristina posizione, dimensioni e stile della finestra precedenti al PiP.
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
        .manage(PipState::default())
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
            toggle_favorite,
            pip_enter,
            pip_exit
        ])
        .run(tauri::generate_context!())
        .expect("errore durante l'avvio di ROMMAT TV");
}
