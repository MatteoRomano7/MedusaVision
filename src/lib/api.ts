import { invoke } from "@tauri-apps/api/core";
import type {
  DownloadItem,
  EpgProgram,
  Favorites,
  FavKind,
  Playlist,
  Profile,
  ProfileInput,
  ResolvedStream,
  SeriesDetail,
  UpdateInfo,
} from "./types";

export interface DownloadInput {
  profileId?: string;
  id: string;
  kind: "movie" | "episode";
  name: string;
  logo?: string | null;
  subtitle?: string | null;
  seriesId?: string | null;
  season?: number | null;
  episode?: number | null;
  episodeId?: string | null;
}

export const api = {
  listProfiles: () => invoke<Profile[]>("list_profiles"),
  saveProfile: (input: ProfileInput) => invoke<Profile>("save_profile", { input }),
  deleteProfile: (id: string) => invoke<void>("delete_profile", { id }),
  syncProfile: (id: string) => invoke<Playlist>("sync_profile", { id }),
  getPlaylist: (id: string) => invoke<Playlist | null>("get_playlist", { id }),
  getSeriesInfo: (profileId: string, seriesId: string, fallbackName?: string) =>
    invoke<SeriesDetail>("get_series_info", { profileId, seriesId, fallbackName }),
  epgChannel: (
    profileId: string,
    mode: "now" | "day",
    opts: { streamId?: string | null; tvgId?: string | null },
  ) =>
    invoke<EpgProgram[]>("epg_channel", {
      profileId,
      mode,
      streamId: opts.streamId ?? null,
      tvgId: opts.tvgId ?? null,
    }),
  getFavorites: (profileId: string) => invoke<Favorites>("get_favorites", { profileId }),
  toggleFavorite: (profileId: string, kind: FavKind, itemId: string) =>
    invoke<Favorites>("toggle_favorite", { profileId, kind, itemId }),
  pipEnter: () => invoke<void>("pip_enter"),
  pipExit: () => invoke<void>("pip_exit"),
  resolveStream: (url: string) => invoke<ResolvedStream>("resolve_stream", { url }),
  surfaceOrder: (onTop: boolean) => invoke<void>("plugin:video|native_surface_order", { onTop }),
  checkUpdate: () => invoke<UpdateInfo>("check_update"),
  downloadUpdate: () => invoke<string>("download_update"),
  installUpdate: () => invoke<string>("install_update"),
  downloadsList: () => invoke<DownloadItem[]>("downloads_list"),
  downloadStart: (input: DownloadInput) => invoke<DownloadItem>("download_start", { ...input } as unknown as Record<string, unknown>),
  downloadRemove: (id: string) => invoke<DownloadItem[]>("download_remove", { id }),
  openRelease: (url: string) => invoke<void>("open_release", { url }),
  quitApp: () => invoke<void>("quit_app"),
};

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function errText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Si è verificato un errore imprevisto.";
}
