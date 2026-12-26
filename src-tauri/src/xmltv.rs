use crate::models::EpgProgram;
use crate::xtream::parse_datetime_utc;
use quick_xml::events::Event;
use quick_xml::Reader;
use std::collections::{HashMap, HashSet};

struct Current {
    channel: String,
    start: i64,
    end: i64,
    title: String,
    desc: String,
    /// 0 = nessuno, 1 = title, 2 = desc
    tag: u8,
}

fn attr_value(e: &quick_xml::events::BytesStart, key: &str) -> Option<String> {
    for a in e.attributes().flatten() {
        if a.key.as_ref().eq_ignore_ascii_case(key.as_bytes()) {
            match a.unescape_value() {
                Ok(v) => return Some(v.into_owned()),
                Err(_) => return Some(String::from_utf8_lossy(a.value.as_ref()).into_owned()),
            }
        }
    }
    None
}

/// Estrae i programmi EPG (XMLTV) per i soli canali richiesti (tvg-id).
pub fn parse_filtered(xml: &str, wanted: &HashSet<String>) -> HashMap<String, Vec<EpgProgram>> {
    let mut out: HashMap<String, Vec<EpgProgram>> = HashMap::new();
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);
    let mut cur: Option<Current> = None;

    loop {
        match reader.read_event() {
            Ok(Event::Start(e)) => {
                let name = e.name();
                let local = name.as_ref();
                if local.eq_ignore_ascii_case(b"programme") {
                    cur = None;
                    if let (Some(channel), Some(start_s), Some(stop_s)) = (
                        attr_value(&e, "channel"),
                        attr_value(&e, "start"),
                        attr_value(&e, "stop"),
                    ) {
                        if wanted.contains(&channel) {
                            if let (Some(start), Some(end)) =
                                (parse_datetime_utc(&start_s), parse_datetime_utc(&stop_s))
                            {
                                if end > start {
                                    cur = Some(Current {
                                        channel,
                                        start,
                                        end,
                                        title: String::new(),
                                        desc: String::new(),
                                        tag: 0,
                                    });
                                }
                            }
                        }
                    }
                } else if let Some(c) = cur.as_mut() {
                    if local.eq_ignore_ascii_case(b"title") {
                        c.tag = 1;
                    } else if local.eq_ignore_ascii_case(b"desc") {
                        c.tag = 2;
                    }
                }
            }
            Ok(Event::Text(e)) => {
                if let Some(c) = cur.as_mut() {
                    if c.tag != 0 {
                        let text = match e.unescape() {
                            Ok(t) => t.into_owned(),
                            Err(_) => String::from_utf8_lossy(e.as_ref()).into_owned(),
                        };
                        if c.tag == 1 {
                            c.title.push_str(&text);
                        } else {
                            c.desc.push_str(&text);
                        }
                    }
                }
            }
            Ok(Event::CData(e)) => {
                if let Some(c) = cur.as_mut() {
                    if c.tag != 0 {
                        let text = String::from_utf8_lossy(e.as_ref()).into_owned();
                        if c.tag == 1 {
                            c.title.push_str(&text);
                        } else {
                            c.desc.push_str(&text);
                        }
                    }
                }
            }
            Ok(Event::End(e)) => {
                let name = e.name();
                let local = name.as_ref();
                if local.eq_ignore_ascii_case(b"programme") {
                    if let Some(c) = cur.take() {
                        let title = c.title.split_whitespace().collect::<Vec<_>>().join(" ");
                        let desc = c.desc.split_whitespace().collect::<Vec<_>>().join(" ");
                        out.entry(c.channel).or_default().push(EpgProgram {
                            title: if title.is_empty() { "Programma".into() } else { title },
                            description: desc,
                            start: c.start,
                            end: c.end,
                        });
                    }
                } else if let Some(c) = cur.as_mut() {
                    if local.eq_ignore_ascii_case(b"title") || local.eq_ignore_ascii_case(b"desc") {
                        c.tag = 0;
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
    }

    for list in out.values_mut() {
        list.sort_by_key(|p| p.start);
        list.dedup_by(|a, b| a.start == b.start && a.title == b.title);
    }
    out
}
