use crate::models::{Channel, VodItem};
use std::collections::HashMap;
use std::hash::{Hash, Hasher};

pub struct ParsedM3u {
    pub live: Vec<Channel>,
    pub movies: Vec<VodItem>,
    pub epg_url: Option<String>,
}

fn parse_attrs(input: &str) -> HashMap<String, String> {
    let chars: Vec<char> = input.chars().collect();
    let n = chars.len();
    let mut map = HashMap::new();
    let mut i = 0;
    while i < n {
        while i < n && (chars[i].is_whitespace() || chars[i] == ',') {
            i += 1;
        }
        if i >= n {
            break;
        }
        let ks = i;
        while i < n && chars[i] != '=' && !chars[i].is_whitespace() && chars[i] != ',' {
            i += 1;
        }
        if i >= n || chars[i] != '=' {
            if i == ks {
                i += 1;
            }
            continue;
        }
        let key: String = chars[ks..i].iter().collect::<String>().to_lowercase();
        i += 1; // '='
        let val = if i < n && (chars[i] == '"' || chars[i] == '\'') {
            let quote = chars[i];
            i += 1;
            let vs = i;
            while i < n && chars[i] != quote {
                i += 1;
            }
            let v: String = chars[vs..i].iter().collect();
            if i < n {
                i += 1;
            }
            v
        } else {
            let vs = i;
            while i < n && !chars[i].is_whitespace() {
                i += 1;
            }
            chars[vs..i].iter().collect()
        };
        if !key.is_empty() {
            map.insert(key, val.trim().to_string());
        }
    }
    map
}

fn stable_id(kind: &str, url: &str, name: &str) -> String {
    let mut h = std::collections::hash_map::DefaultHasher::new();
    kind.hash(&mut h);
    url.hash(&mut h);
    name.hash(&mut h);
    format!("m-{:016x}", h.finish())
}

fn extension_of(url_lower: &str) -> Option<&'static str> {
    let without_query = url_lower.split(['?', '#']).next().unwrap_or(url_lower);
    let file = without_query.rsplit('/').next().unwrap_or("");
    let ext = file.rsplit_once('.').map(|(_, e)| e)?;
    match ext {
        "mp4" => Some("mp4"),
        "mkv" => Some("mkv"),
        "avi" => Some("avi"),
        "mov" => Some("mov"),
        "m4v" => Some("m4v"),
        "webm" => Some("webm"),
        "wmv" => Some("wmv"),
        "mpg" | "mpeg" => Some("mpg"),
        "flv" => Some("flv"),
        _ => None,
    }
}

pub fn parse(content: &str) -> ParsedM3u {
    let mut live: Vec<Channel> = Vec::new();
    let mut movies: Vec<VodItem> = Vec::new();
    let mut epg_url: Option<String> = None;
    let mut pending: Option<HashMap<String, String>> = None;
    let mut pending_name = String::new();
    let mut extgrp: Option<String> = None;

    for raw_line in content.lines() {
        let line = raw_line.trim().trim_start_matches('\u{feff}');
        if line.is_empty() {
            continue;
        }
        if line.starts_with('#') {
            let upper = line.to_ascii_uppercase();
            if upper.starts_with("#EXTM3U") {
                let attrs = parse_attrs(line);
                if let Some(v) = attrs.get("url-tvg").or_else(|| attrs.get("x-tvg-url")) {
                    let first = v.split(',').next().unwrap_or("").trim();
                    if first.starts_with("http") {
                        epg_url = Some(first.to_string());
                    }
                }
                continue;
            }
            if let Some(rest) = line.strip_prefix("#EXTINF:") {
                let mut in_quotes = false;
                let mut last_comma: Option<usize> = None;
                for (idx, ch) in rest.char_indices() {
                    match ch {
                        '"' => in_quotes = !in_quotes,
                        ',' if !in_quotes => last_comma = Some(idx),
                        _ => {}
                    }
                }
                let (attr_str, name) = match last_comma {
                    Some(idx) => (&rest[..idx], rest[idx + 1..].trim().to_string()),
                    None => (rest, String::new()),
                };
                pending = Some(parse_attrs(attr_str));
                pending_name = name;
                continue;
            }
            if let Some(rest) = line.strip_prefix("#EXTGRP:") {
                let g = rest.trim();
                if !g.is_empty() {
                    extgrp = Some(g.to_string());
                }
            }
            continue;
        }
        // riga URL (o coppia chiave=valore di alcune liste, ignorata)
        let url = line.to_string();
        let lower = url.to_ascii_lowercase();
        if !(lower.starts_with("http://") || lower.starts_with("https://")) {
            continue;
        }
        let attrs = pending.take().unwrap_or_default();
        let name = {
            let n = pending_name.trim().to_string();
            if n.is_empty() {
                let tail = url.split(['?', '#']).next().unwrap_or(&url);
                tail.rsplit('/').next().unwrap_or("Senza nome").to_string()
            } else {
                n
            }
        };
        pending_name.clear();
        let group = attrs
            .get("group-title")
            .filter(|g| !g.trim().is_empty())
            .cloned()
            .or_else(|| extgrp.clone())
            .unwrap_or_else(|| "Senza categoria".into());
        extgrp = None;
        let logo = attrs
            .get("tvg-logo")
            .filter(|l| !l.trim().is_empty())
            .cloned();
        let tvg_id = attrs
            .get("tvg-id")
            .filter(|t| !t.trim().is_empty())
            .cloned();

        let is_movie_path = lower.contains("/movie/");
        let is_series_path = lower.contains("/series/");
        let ext = extension_of(&lower);

        if is_movie_path || is_series_path || ext.is_some() {
            let container = ext.or(Some("mp4")).map(|e| e.to_string());
            let mut m_group = group.clone();
            if is_series_path {
                m_group = format!("Serie · {group}");
            }
            movies.push(VodItem {
                id: stable_id("v", &url, &name),
                name,
                group: m_group,
                logo,
                url: Some(url),
                stream_id: None,
                year: None,
                rating: None,
                plot: None,
                container,
            });
        } else {
            live.push(Channel {
                id: stable_id("c", &url, &name),
                name,
                group,
                logo,
                url,
                stream_id: None,
                tvg_id,
            });
        }
    }

    ParsedM3u { live, movies, epg_url }
}
