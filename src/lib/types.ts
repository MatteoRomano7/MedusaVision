export interface Profile {
  id: string;
  name: string;
  kind: "xtream" | "m3u";
  host?: string | null;
  port?: string | null;
  https?: boolean | null;
  username?: string | null;
  m3uUrl?: string | null;
  epgUrl?: string | null;
  createdAt: number;
  lastSync?: number | null;
}

export interface ProfileInput {
  id?: string;
  name: string;
  kind: "xtream" | "m3u";
  host?: string;
  port?: string;
  https?: boolean;
  username?: string;
  password?: string;
  m3uUrl?: string;
  epgUrl?: string;
}

export interface Channel {
  id: string;
  name: string;
  group: string;
  logo?: string | null;
  url: string;
  streamId?: string | null;
  tvgId?: string | null;
}

export interface VodItem {
  id: string;
  name: string;
  group: string;
  logo?: string | null;
  url?: string | null;
  streamId?: string | null;
  year?: string | null;
  rating?: string | null;
  plot?: string | null;
  container?: string | null;
}

export interface Playlist {
  profileId: string;
  kind: "xtream" | "m3u";
  live: Channel[];
  movies: VodItem[];
  series: VodItem[];
  epgUrl?: string | null;
  updatedAt: number;
}

export interface EpgProgram {
  title: string;
  description: string;
  start: number;
  end: number;
}

export interface Episode {
  id: string;
  streamId: string;
  title: string;
  season: number;
  episode: number;
  url: string;
  plot?: string | null;
  duration?: string | null;
}

export interface Season {
  season: number;
  episodes: Episode[];
}

export interface SeriesDetail {
  seriesId: string;
  name: string;
  plot?: string | null;
  logo?: string | null;
  seasons: Season[];
}

export interface Favorites {
  channels: string[];
  movies: string[];
  series: string[];
}

export type PlayableKind = "live" | "movie" | "episode";

export interface PlayableItem {
  id: string;
  name: string;
  group: string;
  logo?: string | null;
  url: string;
  kind: PlayableKind;
  streamId?: string | null;
  tvgId?: string | null;
  subtitle?: string;
  plot?: string | null;
  rating?: string | null;
  year?: string | null;
  seriesId?: string;
  season?: number;
  episode?: number;
  episodeId?: string;
}

export interface ResumeEntry {
  id: string;
  kind: "movie" | "episode";
  name: string;
  logo?: string | null;
  position: number;
  duration: number;
  updatedAt: number;
  seriesId?: string;
  season?: number;
  episode?: number;
  episodeId?: string;
  subtitle?: string;
}

export type View =
  | "home"
  | "live"
  | "movies"
  | "series"
  | "favorites"
  | "guide"
  | "multistream"
  | "downloads"
  | "recent"
  | "hidden"
  | "settings";

export interface ResolvedStream {
  url: string;
  title: string | null;
  userAgent: string | null;
  headers: Record<string, string>;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  releaseName: string;
  publishedAt: string | null;
  notes: string;
  htmlUrl: string;
  assetName: string | null;
  assetUrl: string | null;
  assetSize: number | null;
}

export type FavKind = "channels" | "movies" | "series";

export interface Toast {
  id: number;
  kind: "info" | "success" | "error";
  message: string;
}

export type DownloadStatus = "downloading" | "done" | "error";

export interface DownloadItem {
  id: string;
  kind: "movie" | "episode";
  name: string;
  subtitle?: string | null;
  logo?: string | null;
  seriesId?: string | null;
  season?: number | null;
  episode?: number | null;
  episodeId?: string | null;
  path: string;
  size: number;
  received: number;
  total?: number | null;
  status: DownloadStatus;
  error?: string | null;
  createdAt: number;
}
