import { create } from "zustand";
import { api, errText, isTauri } from "./api";
import { lsGet, lsSet } from "./format";
import type {
  Channel,
  EpgProgram,
  Favorites,
  FavKind,
  PlayableItem,
  Playlist,
  Profile,
  ProfileInput,
  SeriesDetail,
  Toast,
  View,
  VodItem,
} from "./types";

export interface ChannelRef {
  id: string;
  streamId?: string | null;
  tvgId?: string | null;
}

const emptyFav = (): Favorites => ({ channels: [], movies: [], series: [] });

interface AppStore {
  ready: boolean;
  bootError: string | null;
  profiles: Profile[];
  activeProfileId: string | null;
  playlist: Playlist | null;
  favorites: Favorites;
  view: View;
  query: string;
  player: PlayableItem | null;
  seriesDetail: SeriesDetail | null;
  seriesLoading: boolean;
  modal: "add" | "edit" | null;
  paletteOpen: boolean;
  syncing: boolean;
  toasts: Toast[];
  recents: string[];
  guideChannel: Channel | null;
  epgNow: Record<string, EpgProgram[]>;
  epgNowFetched: Record<string, number>;
  epgNowLoading: Record<string, boolean>;
  epgNowError: Record<string, string | undefined>;
  epgDay: Record<string, EpgProgram[]>;
  epgDayStatus: Record<string, "loading" | "done" | "error" | undefined>;
  epgDayError: Record<string, string | undefined>;

  boot: () => Promise<void>;
  activate: (id: string) => Promise<void>;
  saveProfile: (input: ProfileInput) => Promise<Profile>;
  deleteProfile: (id: string) => Promise<void>;
  syncProfile: (id?: string, quiet?: boolean) => Promise<void>;
  setView: (v: View) => void;
  setQuery: (q: string) => void;
  setModal: (m: "add" | "edit" | null) => void;
  setPalette: (open: boolean) => void;
  openPlayer: (item: PlayableItem) => void;
  playChannel: (ch: { id: string; name: string; group: string; logo?: string | null; url: string; streamId?: string | null; tvgId?: string | null }) => void;
  playMovie: (m: VodItem) => void;
  closePlayer: () => void;
  toggleFavorite: (kind: FavKind, id: string) => Promise<void>;
  openSeries: (item: VodItem) => Promise<void>;
  closeSeries: () => void;
  openGuide: (ch: Channel) => void;
  closeGuide: () => void;
  loadEpgNow: (ch: ChannelRef, force?: boolean) => Promise<void>;
  loadEpgDay: (ch: ChannelRef) => Promise<void>;
  retryEpgDay: (ch: ChannelRef) => void;
  toast: (kind: Toast["kind"], message: string) => void;
  dismissToast: (id: number) => void;
}

let toastSeq = 1;

export const useApp = create<AppStore>((set, get) => {
  // Coda EPG "in onda": al massimo 4 richieste contemporanee al provider.
  const pendingNow: Array<{ pid: string; ch: ChannelRef }> = [];
  let activeNow = 0;

  const pumpNow = () => {
    while (activeNow < 4 && pendingNow.length > 0) {
      const job = pendingNow.shift()!;
      if (get().activeProfileId !== job.pid) {
        set((s) => ({ epgNowLoading: { ...s.epgNowLoading, [job.ch.id]: false } }));
        continue;
      }
      activeNow++;
      void runNow(job.pid, job.ch).finally(() => {
        activeNow--;
        pumpNow();
      });
    }
  };

  const runNow = async (pid: string, ch: ChannelRef) => {
    const key = ch.id;
    try {
      const list = await api.epgChannel(pid, "now", { streamId: ch.streamId, tvgId: ch.tvgId });
      if (get().activeProfileId !== pid) return;
      set((s) => ({
        epgNow: { ...s.epgNow, [key]: list },
        epgNowFetched: { ...s.epgNowFetched, [key]: Date.now() },
      }));
    } catch (e) {
      if (get().activeProfileId === pid) {
        set((s) => ({ epgNowError: { ...s.epgNowError, [key]: errText(e) } }));
      }
    } finally {
      set((s) => ({ epgNowLoading: { ...s.epgNowLoading, [key]: false } }));
    }
  };

  return {
  ready: false,
  bootError: null,
  profiles: [],
  activeProfileId: null,
  playlist: null,
  favorites: emptyFav(),
  view: "home",
  query: "",
  player: null,
  seriesDetail: null,
  seriesLoading: false,
  modal: null,
  paletteOpen: false,
  syncing: false,
  toasts: [],
  recents: [],
  guideChannel: null,
  epgNow: {},
  epgNowFetched: {},
  epgNowLoading: {},
  epgNowError: {},
  epgDay: {},
  epgDayStatus: {},
  epgDayError: {},

  boot: async () => {
    set({ bootError: null, ready: false });
    if (!isTauri()) {
      set({ ready: true, bootError: "L'ambiente desktop non è disponibile: avvia ROMMAT TV come applicazione." });
      return;
    }
    try {
      const profiles = await api.listProfiles();
      set({ profiles });
      if (profiles.length === 0) {
        set({ ready: true, view: "settings" });
        return;
      }
      const last = lsGet<string | null>("rommat:active", null);
      const target = profiles.find((p) => p.id === last) ?? profiles[0];
      await get().activate(target.id);
    } catch (e) {
      set({ ready: true, bootError: errText(e) });
    }
  },

  activate: async (id) => {
    pendingNow.length = 0;
    lsSet("rommat:active", id);
    set({
      activeProfileId: id,
      view: "home",
      query: "",
      seriesDetail: null,
      seriesLoading: false,
      player: null,
      guideChannel: null,
      epgNow: {},
      epgNowFetched: {},
      epgNowLoading: {},
      epgNowError: {},
      epgDay: {},
      epgDayStatus: {},
      epgDayError: {},
      recents: lsGet<string[]>(`rommat:recents:${id}`, []),
      playlist: null,
      favorites: emptyFav(),
    });
    try {
      const [playlist, favorites] = await Promise.all([api.getPlaylist(id), api.getFavorites(id)]);
      if (get().activeProfileId !== id) return;
      set({ playlist, favorites: normalizeFav(favorites), ready: true });
      if (!playlist) {
        await get().syncProfile(id, true);
        const st = get();
        if (st.activeProfileId === id && st.playlist) {
          get().toast(
            "success",
            `Sincronizzato: ${st.playlist.live.length} canali live, ${st.playlist.movies.length} film, ${st.playlist.series.length} serie.`,
          );
        }
      }
    } catch (e) {
      set({ ready: true });
      get().toast("error", errText(e));
    }
  },

  saveProfile: async (input) => {
    const saved = await api.saveProfile(input);
    const profiles = await api.listProfiles();
    set({ profiles });
    if (!input.id) {
      await get().activate(saved.id);
    } else {
      get().toast("success", "Profilo aggiornato.");
    }
    return saved;
  },

  deleteProfile: async (id) => {
    try {
      await api.deleteProfile(id);
      const rest = get().profiles.filter((p) => p.id !== id);
      set({ profiles: rest });
      get().toast("success", "Profilo eliminato.");
      if (get().activeProfileId === id) {
        const next = rest[0]?.id ?? null;
        if (next) {
          await get().activate(next);
        } else {
          lsSet("rommat:active", null);
          set({
            activeProfileId: null,
            playlist: null,
            favorites: emptyFav(),
            player: null,
            view: "home",
            seriesDetail: null,
            seriesLoading: false,
            epgNow: {},
            epgDay: {},
            epgDayStatus: {},
            epgDayError: {},
            epgNowError: {},
            recents: [],
          });
        }
      }
    } catch (e) {
      get().toast("error", errText(e));
    }
  },

  syncProfile: async (id, quiet) => {
    const target = id ?? get().activeProfileId;
    if (!target || get().syncing) return;
    set({ syncing: true });
    try {
      const pl = await api.syncProfile(target);
      const profiles = await api.listProfiles();
      set({ profiles });
      if (get().activeProfileId === target) {
        // Dopo un nuovo sync il palinsesto del giorno va riletto dal provider.
        set({
          playlist: pl,
          guideChannel: null,
          epgDay: {},
          epgDayStatus: {},
          epgDayError: {},
        });
      }
      if (!quiet) {
        get().toast(
          "success",
          `Sincronizzato: ${pl.live.length} canali live, ${pl.movies.length} film, ${pl.series.length} serie.`,
        );
      }
    } catch (e) {
      get().toast("error", errText(e));
    } finally {
      set({ syncing: false });
    }
  },

  setView: (v) => {
    if (v === "series" && get().view !== "series") {
      set({ seriesDetail: null, seriesLoading: false });
    }
    if (v === "multistream") {
      set({ player: null, guideChannel: null, modal: null });
    }
    set({ view: v, query: "", paletteOpen: false });
  },

  setQuery: (q) => set({ query: q }),
  setModal: (m) => set({ modal: m }),
  setPalette: (open) => set({ paletteOpen: open }),

  openPlayer: (item) => {
    const pid = get().activeProfileId;
    let recents = get().recents;
    if (item.kind === "live" && pid) {
      recents = [item.id, ...recents.filter((x) => x !== item.id)].slice(0, 16);
      lsSet(`rommat:recents:${pid}`, recents);
    }
    set({ player: item, paletteOpen: false, recents });
  },

  playChannel: (ch) => {
    get().openPlayer({
      id: ch.id,
      name: ch.name,
      group: ch.group,
      logo: ch.logo,
      url: ch.url,
      kind: "live",
      streamId: ch.streamId,
      tvgId: ch.tvgId,
    });
  },

  playMovie: (m) => {
    if (!m.url) {
      get().toast("info", "Stream non disponibile per questo titolo.");
      return;
    }
    get().openPlayer({
      id: m.id,
      name: m.name,
      group: m.group,
      logo: m.logo,
      url: m.url,
      kind: "movie",
      streamId: m.streamId,
      plot: m.plot,
      rating: m.rating,
      year: m.year,
    });
  },

  closePlayer: () => set({ player: null }),

  toggleFavorite: async (kind, id) => {
    const pid = get().activeProfileId;
    if (!pid) return;
    const prev = get().favorites;
    const list = prev[kind];
    const next: Favorites = {
      ...prev,
      [kind]: list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
    };
    set({ favorites: next });
    try {
      const res = await api.toggleFavorite(pid, kind, id);
      if (get().activeProfileId === pid) set({ favorites: normalizeFav(res) });
    } catch (e) {
      if (get().activeProfileId === pid) set({ favorites: prev });
      get().toast("error", errText(e));
    }
  },

  openSeries: async (item) => {
    const pid = get().activeProfileId;
    if (!pid) return;
    set({ view: "series", query: "", seriesDetail: null, seriesLoading: true });
    try {
      const detail = await api.getSeriesInfo(pid, item.id, item.name);
      if (get().activeProfileId !== pid) return;
      set({ seriesDetail: detail, seriesLoading: false });
    } catch (e) {
      set({ seriesLoading: false, seriesDetail: null });
      get().toast("error", errText(e));
    }
  },

  closeSeries: () => set({ seriesDetail: null, seriesLoading: false }),

  openGuide: (ch) => set({ guideChannel: ch }),
  closeGuide: () => set({ guideChannel: null }),

  loadEpgNow: async (ch, force = false) => {
    const st = get();
    const pid = st.activeProfileId;
    const key = ch.id;
    if (!pid || (!ch.streamId && !ch.tvgId)) return;
    if (st.epgNowLoading[key]) return;
    if (!force && st.epgNow[key] && Date.now() - (st.epgNowFetched[key] ?? 0) < 45_000) return;
    set((s) => ({
      epgNowLoading: { ...s.epgNowLoading, [key]: true },
      epgNowError: { ...s.epgNowError, [key]: undefined },
    }));
    pendingNow.push({ pid, ch });
    pumpNow();
  },

  loadEpgDay: async (ch) => {
    const st = get();
    const pid = st.activeProfileId;
    const key = ch.id;
    if (!pid) return;
    if (!ch.streamId && !ch.tvgId) return;
    if (st.epgDayStatus[key] === "loading" || st.epgDayStatus[key] === "done") return;
    set((s) => ({
      epgDayStatus: { ...s.epgDayStatus, [key]: "loading" },
      epgDayError: { ...s.epgDayError, [key]: undefined },
    }));
    try {
      const list = await api.epgChannel(pid, "day", { streamId: ch.streamId, tvgId: ch.tvgId });
      if (get().activeProfileId !== pid) return;
      set((s) => ({
        epgDay: { ...s.epgDay, [key]: list },
        epgDayStatus: { ...s.epgDayStatus, [key]: "done" },
      }));
    } catch (e) {
      if (get().activeProfileId !== pid) return;
      set((s) => ({
        epgDayStatus: { ...s.epgDayStatus, [key]: "error" },
        epgDayError: { ...s.epgDayError, [key]: errText(e) },
      }));
    }
  },

  retryEpgDay: (ch) => {
    set((s) => ({
      epgDayStatus: { ...s.epgDayStatus, [ch.id]: undefined },
      epgDayError: { ...s.epgDayError, [ch.id]: undefined },
    }));
    void get().loadEpgDay(ch);
  },

  toast: (kind, message) => {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }));
    window.setTimeout(() => get().dismissToast(id), kind === "error" ? 6500 : 4200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
};
});


function normalizeFav(f: Favorites | null | undefined): Favorites {
  return {
    channels: f?.channels ?? [],
    movies: f?.movies ?? [],
    series: f?.series ?? [],
  };
}
