use crate::models::*;
use base64::Engine;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Estrae schema, host e porta da un profilo, accettando anche host incollati
/// come "http://host:8080" o "host/qualsiasi".
pub fn normalize(p: &Profile) -> (String, String, String) {
    let raw = p.host.clone().unwrap_or_default().trim().to_string();
    let prefer_https = p.https.unwrap_or(false);
    let (scheme, rest) = if let Some(r) = raw.strip_prefix("https://") {
        ("https".to_string(), r.to_string())
    } else if let Some(r) = raw.strip_prefix("http://") {
        ("http".to_string(), r.to_string())
    } else {
        ((if prefer_https { "https" } else { "http" }).to_string(), raw)
    };
    let rest = rest.split('/').next().unwrap_or("").trim().to_string();
    let (host, mut port) = if !rest.starts_with('[') {
        match rest.rsplit_once(':') {
            Some((h, pt)) if !pt.is_empty() && pt.chars().all(|c| c.is_ascii_digit()) => {
                (h.to_string(), pt.to_string())
            }
            _ => (rest.clone(), String::new()),
        }
    } else {
        (rest.clone(), String::new())
    };
    if let Some(pt) = &p.port {
        if !pt.trim().is_empty() && !rest.contains(':') {
            port = pt.trim().to_string();
        }
    }
    if port.is_empty() {
        port = if scheme == "https" { "443".into() } else { "80".into() };
    }
    (scheme, host, port)
}

pub fn origin(p: &Profile) -> String {
    let (scheme, host, port) = normalize(p);
    format!("{scheme}://{host}:{port}")
}

pub fn sanitize_err(e: reqwest::Error) -> String {
    // senza_url evita che credenziali eventualmente presenti finiscano negli errori
    let e = e.without_url();
    if e.is_timeout() {
        "Tempo scaduto: il server non risponde.".to_string()
    } else if e.is_connect() {
        "Connessione non riuscita: controlla host, porta e HTTPS.".to_string()
    } else {
        format!("Errore di rete: {e}")
    }
}

pub fn as_str(v: &Value) -> String {
    match v {
        Value::String(s) => s.trim().to_string(),
        Value::Number(n) => n.to_string(),
        _ => String::new(),
    }
}

pub fn decode_b64(input: &str) -> String {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(trimmed) {
        if let Ok(text) = String::from_utf8(bytes) {
            return text;
        }
    }
    input.to_string()
}

pub fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/// Converte "YYYY-MM-DD HH:MM:SS" (orario del server, trattato come UTC per coerenza)
/// nell'epoch in secondi. Somma l'offset se presente nella stringa.
pub fn parse_datetime_utc(s: &str) -> Option<i64> {
    let s = s.trim();
    let digits: Vec<char> = s.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() < 14 {
        return None;
    }
    let num = |a: usize, b: usize| -> i64 {
        digits[a..b].iter().collect::<String>().parse::<i64>().unwrap_or(0)
    };
    let (y, mo, d, h, mi, sec) = (num(0, 4), num(4, 6), num(6, 8), num(8, 10), num(10, 12), num(12, 14));
    if !(1..=12).contains(&mo) || !(1..=31).contains(&d) {
        return None;
    }
    let days = days_from_civil(y, mo, d);
    let mut ts = days * 86_400 + h * 3600 + mi * 60 + sec;
    // fuso orario tipo "+0100" o "+01:00" in coda (solo per formati compatti)
    let tail: String = s.chars().skip_while(|c| !c.is_ascii_digit()).collect();
    if let Some(pos) = tail.find(|c| c == '+' || c == '-') {
        let after = &tail[pos + 1..];
        let tz: String = after.chars().filter(|c| c.is_ascii_digit()).take(4).collect();
        if tz.len() == 4 {
            let off = tz[0..2].parse::<i64>().unwrap_or(0) * 3600 + tz[2..4].parse::<i64>().unwrap_or(0) * 60;
            ts -= if tail.as_bytes()[pos] == b'+' { off } else { -off };
        }
    }
    Some(ts)
}

async fn api_raw(
    http: &reqwest::Client,
    p: &Profile,
    secret: &str,
    action: Option<&str>,
    extra: &[(&str, String)],
) -> Result<Value, String> {
    let user = p.username.clone().unwrap_or_default();
    let mut params: Vec<(String, String)> = vec![
        ("username".into(), user),
        ("password".into(), secret.to_string()),
    ];
    if let Some(a) = action {
        params.push(("action".into(), a.to_string()));
    }
    for (k, v) in extra {
        params.push(((*k).to_string(), v.clone()));
    }
    let url = format!("{}/player_api.php", origin(p));
    let resp = http
        .get(&url)
        .query(&params)
        .timeout(Duration::from_secs(30))
        .send()
        .await
        .map_err(sanitize_err)?;
    let status = resp.status();
    if !status.is_success() {
        return Err(format!("Il server Xtream ha risposto HTTP {}.", status.as_u16()));
    }
    let text = resp.text().await.map_err(sanitize_err)?;
    serde_json::from_str::<Value>(&text).map_err(|_| {
        "Risposta non valida dal server Xtream: controlla host, porta e HTTPS.".to_string()
    })
}

async fn api(
    http: &reqwest::Client,
    p: &Profile,
    secret: &str,
    action: Option<&str>,
    extra: &[(&str, String)],
) -> Result<Value, String> {
    api_raw(http, p, secret, action, extra).await
}

pub async fn fetch_playlist(
    http: &reqwest::Client,
    p: &Profile,
    secret: &str,
    profile_id: &str,
) -> Result<Playlist, String> {
    let info = api_raw(http, p, secret, None, &[]).await?;
    let user_info = info.get("user_info").cloned().unwrap_or(Value::Null);
    let auth = as_str(&user_info["auth"]);
    if auth != "1" {
        let msg = as_str(&user_info["message"]);
        if !msg.is_empty() {
            return Err(format!("Accesso rifiutato dal server: {msg}"));
        }
        return Err("Credenziali non valide o account scaduto (auth = 0).".into());
    }
    let status = as_str(&user_info["status"]);
    if !status.is_empty() && status != "Active" {
        return Err(format!("Account non attivo (stato: {status})."));
    }
    let formats: Vec<String> = user_info["allowed_output_formats"]
        .as_array()
        .map(|a| a.iter().map(as_str).collect())
        .unwrap_or_default();
    let live_ext = if formats.iter().any(|f| f == "m3u8") { "m3u8" } else { "ts" };
    let base = origin(p);
    let user = p.username.clone().unwrap_or_default();
    let pass = secret.to_string();

    let live_cats = fetch_categories(http, p, secret, "get_live_categories").await;
    let vod_cats = fetch_categories(http, p, secret, "get_vod_categories").await;
    let series_cats = fetch_categories(http, p, secret, "get_series_categories").await;

    let live_raw = api(http, p, secret, Some("get_live_streams"), &[]).await?;
    let mut live = Vec::new();
    if let Some(arr) = live_raw.as_array() {
        for s in arr {
            let stream_id = as_str(&s["stream_id"]);
            if stream_id.is_empty() {
                continue;
            }
            let name = {
                let n = as_str(&s["name"]);
                if n.is_empty() { format!("Canale {stream_id}") } else { n }
            };
            let cat = as_str(&s["category_id"]);
            let group = live_cats
                .get(&cat)
                .cloned()
                .unwrap_or_else(|| if cat.is_empty() { "Senza categoria".into() } else { format!("Categoria {cat}") });
            let logo = {
                let l = as_str(&s["stream_icon"]);
                if l.is_empty() { None } else { Some(l) }
            };
            let tvg = {
                let t = as_str(&s["epg_channel_id"]);
                if t.is_empty() { None } else { Some(t) }
            };
            let url = format!("{base}/live/{user}/{pass}/{stream_id}.{live_ext}");
            live.push(Channel {
                id: format!("x-{stream_id}"),
                name,
                group,
                logo,
                url,
                stream_id: Some(stream_id),
                tvg_id: tvg,
            });
        }
    }

    let vod_raw = api(http, p, secret, Some("get_vod_streams"), &[]).await?;
    let mut movies = Vec::new();
    if let Some(arr) = vod_raw.as_array() {
        for s in arr {
            let stream_id = as_str(&s["stream_id"]);
            if stream_id.is_empty() {
                continue;
            }
            let name = {
                let n = as_str(&s["name"]);
                if n.is_empty() { format!("Film {stream_id}") } else { n }
            };
            let cat = as_str(&s["category_id"]);
            let group = vod_cats
                .get(&cat)
                .cloned()
                .unwrap_or_else(|| if cat.is_empty() { "Film".into() } else { format!("Categoria {cat}") });
            let container = {
                let c = as_str(&s["container_extension"]);
                if c.is_empty() { "mp4".to_string() } else { c }
            };
            let logo = {
                let l = as_str(&s["stream_icon"]);
                if l.is_empty() { None } else { Some(l) }
            };
            let rating = {
                let r = as_str(&s["rating"]);
                if r.is_empty() { None } else { Some(r) }
            };
            let url = format!("{base}/movie/{user}/{pass}/{stream_id}.{container}");
            movies.push(VodItem {
                id: format!("x-{stream_id}"),
                name,
                group,
                logo,
                url: Some(url),
                stream_id: Some(stream_id),
                year: None,
                rating,
                plot: None,
                container: Some(container),
            });
        }
    }

    let series_raw = match api(http, p, secret, Some("get_series"), &[]).await {
        Ok(v) => v,
        Err(_) => Value::Null,
    };
    let mut series = Vec::new();
    if let Some(arr) = series_raw.as_array() {
        for s in arr {
            let sid = as_str(&s["series_id"]);
            if sid.is_empty() {
                continue;
            }
            let name = {
                let n = as_str(&s["name"]);
                if n.is_empty() { format!("Serie {sid}") } else { n }
            };
            let cat = as_str(&s["category_id"]);
            let group = series_cats
                .get(&cat)
                .cloned()
                .unwrap_or_else(|| if cat.is_empty() { "Serie".into() } else { format!("Categoria {cat}") });
            let logo = {
                let l = {
                    let c = as_str(&s["cover"]);
                    if c.is_empty() { as_str(&s["stream_icon"]) } else { c }
                };
                if l.is_empty() { None } else { Some(l) }
            };
            let plot = {
                let pl = as_str(&s["plot"]);
                if pl.is_empty() { None } else { Some(pl) }
            };
            let year = {
                let rd = as_str(&s["releaseDate"]);
                if rd.len() >= 4 { Some(rd.chars().take(4).collect()) } else { None }
            };
            let rating = {
                let r = as_str(&s["rating"]);
                if r.is_empty() { None } else { Some(r) }
            };
            series.push(VodItem {
                id: format!("x-{sid}"),
                name,
                group,
                logo,
                url: None,
                stream_id: Some(sid),
                year,
                rating,
                plot,
                container: None,
            });
        }
    }

    Ok(Playlist {
        profile_id: profile_id.to_string(),
        kind: "xtream".into(),
        live,
        movies,
        series,
        epg_url: None,
        updated_at: now_secs(),
    })
}

async fn fetch_categories(
    http: &reqwest::Client,
    p: &Profile,
    secret: &str,
    action: &str,
) -> HashMap<String, String> {
    let mut map = HashMap::new();
    if let Ok(v) = api(http, p, secret, Some(action), &[]).await {
        if let Some(arr) = v.as_array() {
            for c in arr {
                let id = as_str(&c["category_id"]);
                let name = as_str(&c["category_name"]);
                if !id.is_empty() && !name.is_empty() {
                    map.insert(id, name);
                }
            }
        }
    }
    map
}

fn numeric_id(v: &Value) -> String {
    let s = as_str(v);
    s.strip_prefix("x-").unwrap_or(&s).to_string()
}

pub async fn fetch_series_info(
    http: &reqwest::Client,
    p: &Profile,
    secret: &str,
    series_id: &str,
    fallback_name: &str,
) -> Result<SeriesDetail, String> {
    let sid = numeric_id(&Value::String(series_id.to_string()));
    let raw = api(
        http,
        p,
        secret,
        Some("get_series_info"),
        &[("series_id", sid.clone())],
    )
    .await?;
    if raw.get("episodes").is_none() {
        return Err("Dettagli della serie non disponibili dal server.".into());
    }
    let base = origin(p);
    let user = p.username.clone().unwrap_or_default();
    let pass = secret.to_string();

    let mut seasons_map: BTreeMap<i64, Vec<Episode>> = BTreeMap::new();
    if let Some(obj) = raw["episodes"].as_object() {
        for (key, arr) in obj {
            let key_season = key.trim().parse::<i64>().unwrap_or(0);
            let Some(list) = arr.as_array() else { continue };
            for (idx, ep) in list.iter().enumerate() {
                let ep_id = as_str(&ep["id"]);
                if ep_id.is_empty() {
                    continue;
                }
                let season = {
                    let s = ep["season"].as_i64().unwrap_or(0);
                    if s > 0 { s } else { key_season }
                };
                let ep_num = {
                    let n = ep["episode_num"].as_i64().unwrap_or(0);
                    if n > 0 { n } else { (idx + 1) as i64 }
                };
                let container = {
                    let c = as_str(&ep["container_extension"]);
                    if c.is_empty() { "mp4".to_string() } else { c }
                };
                let title = {
                    let t = as_str(&ep["title"]);
                    if t.is_empty() { format!("Episodio {ep_num}") } else { t }
                };
                let plot = {
                    let pl = as_str(&ep["info"]["plot"]);
                    if pl.is_empty() { None } else { Some(pl) }
                };
                let duration = {
                    // `duration_secs` è in secondi ed è più affidabile del testo libero `duration`.
                    let secs = ep["info"]["duration_secs"]
                        .as_f64()
                        .or_else(|| as_str(&ep["info"]["duration_secs"]).parse::<f64>().ok())
                        .filter(|s| *s >= 60.0);
                    match secs {
                        Some(s) => {
                            let t = s.round() as i64;
                            Some(format!("{:02}:{:02}:{:02}", t / 3600, (t % 3600) / 60, t % 60))
                        }
                        None => {
                            let d = as_str(&ep["info"]["duration"]);
                            if d.is_empty() { None } else { Some(d) }
                        }
                    }
                };
                let url = format!("{base}/series/{user}/{pass}/{ep_id}.{container}");
                seasons_map.entry(season).or_default().push(Episode {
                    id: format!("e-{ep_id}"),
                    stream_id: ep_id,
                    title,
                    season,
                    episode: ep_num,
                    url,
                    plot,
                    duration,
                });
            }
        }
    }

    let mut seasons: Vec<Season> = seasons_map
        .into_iter()
        .map(|(season, mut eps)| {
            eps.sort_by_key(|e| e.episode);
            Season { season, episodes: eps }
        })
        .collect();
    seasons.sort_by_key(|s| s.season);
    if seasons.is_empty() {
        return Err("Nessun episodio disponibile per questa serie.".into());
    }

    let info = &raw["info"];
    let name = {
        let n = as_str(&info["name"]);
        if n.is_empty() { fallback_name.to_string() } else { n }
    };
    let plot = {
        let pl = as_str(&info["plot"]);
        if pl.is_empty() { None } else { Some(pl) }
    };
    let logo = {
        let l = as_str(&info["cover"]);
        if l.is_empty() { None } else { Some(l) }
    };
    Ok(SeriesDetail {
        series_id: sid,
        name,
        plot,
        logo,
        seasons,
    })
}

fn parse_listings(raw: &Value) -> Vec<EpgProgram> {
    let mut out = Vec::new();
    let Some(arr) = raw["epg_listings"].as_array() else {
        return out;
    };
    for item in arr {
        let title = decode_b64(&as_str(&item["title"]));
        let description = decode_b64(&as_str(&item["description"]));
        let start = as_str(&item["start_timestamp"])
            .parse::<i64>()
            .ok()
            .or_else(|| parse_datetime_utc(&as_str(&item["start"])));
        let end = as_str(&item["stop_timestamp"])
            .parse::<i64>()
            .ok()
            .or_else(|| parse_datetime_utc(&as_str(&item["stop"])))
            .or_else(|| parse_datetime_utc(&as_str(&item["end"])));
        if let (Some(start), Some(end)) = (start, end) {
            if end > start && (!title.is_empty() || !description.is_empty()) {
                out.push(EpgProgram {
                    title: if title.is_empty() { "Programma".into() } else { title },
                    description,
                    start,
                    end,
                });
            }
        }
    }
    out.sort_by_key(|p| p.start);
    out.dedup_by(|a, b| a.start == b.start && a.title == b.title);
    out
}

pub async fn fetch_epg_short(
    http: &reqwest::Client,
    p: &Profile,
    secret: &str,
    stream_id: &str,
) -> Result<Vec<EpgProgram>, String> {
    let stream = numeric_id(&Value::String(stream_id.to_string()));
    let raw = api(
        http,
        p,
        secret,
        Some("get_short_epg"),
        &[("stream_id", stream), ("limit", "10".to_string())],
    )
    .await?;
    Ok(parse_listings(&raw))
}

pub async fn fetch_epg_day(
    http: &reqwest::Client,
    p: &Profile,
    secret: &str,
    stream_id: &str,
) -> Result<Vec<EpgProgram>, String> {
    let stream = numeric_id(&Value::String(stream_id.to_string()));
    let raw = api(
        http,
        p,
        secret,
        Some("get_simple_data_table"),
        &[("stream_id", stream)],
    )
    .await?;
    Ok(parse_listings(&raw))
}
