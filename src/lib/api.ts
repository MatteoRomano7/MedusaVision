import { invoke } from "@tauri-apps/api/core";
import type {
  EpgProgram,
  Favorites,
  FavKind,
  Playlist,
  Profile,
  ProfileInput,
  SeriesDetail,
} from "./types";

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
};

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function errText(e: unknown): string {
  if (typeof e === "string") return e;
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return "Si è verificato un errore imprevisto.";
}
