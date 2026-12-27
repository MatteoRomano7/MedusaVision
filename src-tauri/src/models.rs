use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    /// "xtream" | "m3u"
    pub kind: String,
    pub host: Option<String>,
    pub port: Option<String>,
    pub https: Option<bool>,
    pub username: Option<String>,
    pub m3u_url: Option<String>,
    pub epg_url: Option<String>,
    pub created_at: i64,
    pub last_sync: Option<i64>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProfileInput {
    pub id: Option<String>,
    pub name: String,
    pub kind: String,
    pub host: Option<String>,
    pub port: Option<String>,
    pub https: Option<bool>,
    pub username: Option<String>,
    #[serde(default)]
    pub password: Option<String>,
    pub m3u_url: Option<String>,
    pub epg_url: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Channel {
    pub id: String,
    pub name: String,
    pub group: String,
    pub logo: Option<String>,
    pub url: String,
    pub stream_id: Option<String>,
    pub tvg_id: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct VodItem {
    pub id: String,
    pub name: String,
    pub group: String,
    pub logo: Option<String>,
    pub url: Option<String>,
    pub stream_id: Option<String>,
    pub year: Option<String>,
    pub rating: Option<String>,
    pub plot: Option<String>,
    pub container: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub profile_id: String,
    pub kind: String,
    pub live: Vec<Channel>,
    pub movies: Vec<VodItem>,
    pub series: Vec<VodItem>,
    pub epg_url: Option<String>,
    pub updated_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EpgProgram {
    pub title: String,
    pub description: String,
    pub start: i64,
    pub end: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Episode {
    pub id: String,
    pub stream_id: String,
    pub title: String,
    pub season: i64,
    pub episode: i64,
    pub url: String,
    pub plot: Option<String>,
    pub duration: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Season {
    pub season: i64,
    pub episodes: Vec<Episode>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SeriesDetail {
    pub series_id: String,
    pub name: String,
    pub plot: Option<String>,
    pub logo: Option<String>,
    pub seasons: Vec<Season>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Favorites {
    #[serde(default)]
    pub channels: Vec<String>,
    #[serde(default)]
    pub movies: Vec<String>,
    #[serde(default)]
    pub series: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DownloadItem {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub subtitle: Option<String>,
    pub logo: Option<String>,
    pub series_id: Option<String>,
    pub season: Option<i64>,
    pub episode: Option<i64>,
    pub episode_id: Option<String>,
    pub path: String,
    pub size: u64,
    pub received: u64,
    pub total: Option<u64>,
    /// "downloading" | "done" | "error"
    pub status: String,
    pub error: Option<String>,
    pub created_at: i64,
}
