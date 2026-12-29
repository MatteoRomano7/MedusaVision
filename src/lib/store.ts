import { create } from "zustand";
import { isTvDevice } from "./tv";
import { api, errText, isTauri, type DownloadInput } from "./api";
import { EMPTY_HIDDEN, HIDDEN_PIN, lsGet, lsSet, splitPlaylist, type HiddenContent } from "./format";
import type {
  Channel,
  DownloadItem,
  EpgProgram,
  Favorites,
  FavKind,
  PlayableItem,
  Playlist,
  Profile,
  ProfileInput,
  ResumeEntry,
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
  hiddenContent: HiddenContent;
  hiddenUnlocked: boolean;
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
  resume: ResumeEntry[];
  downloads: DownloadItem[];
  resumeOpening: string | null;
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
  playResume: (entry: ResumeEntry) => Promise<void>;
  recordProgress: (profileId: string, item: PlayableItem, position: number, duration: number) => void;
  closePlayer: () => void;
  zap: (delta: 1 | -1) => Promise<void>;
  unlockHidden: (pin: string) => boolean;
  toggleFavorite: (kind: FavKind, id: string) => Promise<void>;
  openSeries: (item: VodItem) => Promise<void>;
  closeSeries: () => void;
  openGuide: (ch: Channel) => void;
  closeGuide: () => void;
  loadDownloads: () => Promise<void>;
  startDownload: (input: DownloadInput) => Promise<void>;
  removeDownload: (id: string) => Promise<void>;
  removeRecentResume: (id: string) => void;
  removeRecentLive: (id: string) => void;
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

  let dlTimer: number | null = null;
  const stopDlPolling = () => {
    if (dlTimer != null) {
      window.clearInterval(dlTimer);
      dlTimer = null;
    }
  };
  const ensureDlPolling = () => {
    if (dlTimer != null) return;
    dlTimer = window.setInterval(() => {
      void get()
        .loadDownloads()
        .then(() => {
          if (!get().downloads.some((d) => d.status === "downloading")) stopDlPolling();
        });
    }, 1000);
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
  hiddenContent: EMPTY_HIDDEN,
  hiddenUnlocked: false,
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
  resume: [],
  downloads: [],
  resumeOpening: null,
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
      set({ ready: true, bootError: "L'ambiente desktop non è disponibile: avvia MedusaVision come applicazione." });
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
      resume: loadResume(id),
      downloads: [],
      resumeOpening: null,
      playlist: null,
      hiddenContent: EMPTY_HIDDEN,
      hiddenUnlocked: false,
      favorites: emptyFav(),
    });
    stopDlPolling();
    try {
      const [rawPlaylist, favorites] = await Promise.all([api.getPlaylist(id), api.getFavorites(id)]);
      if (get().activeProfileId !== id) return;
      const { visible: playlist, hidden } = splitPlaylist(rawPlaylist);
      set({ playlist, hiddenContent: hidden, hiddenUnlocked: false, favorites: normalizeFav(favorites), ready: true });
      void get().loadDownloads();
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
            hiddenContent: EMPTY_HIDDEN,
            hiddenUnlocked: false,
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
            resume: [],
            downloads: [],
            resumeOpening: null,
          });
          stopDlPolling();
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
      const rawPl = await api.syncProfile(target);
      const { visible, hidden } = splitPlaylist(rawPl);
      const pl = visible ?? rawPl;
      const profiles = await api.listProfiles();
      set({ profiles });
      if (get().activeProfileId === target) {
        // Dopo un nuovo sync il palinsesto del giorno va riletto dal provider.
        set({
          playlist: pl,
          hiddenContent: hidden,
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
    set({ view: v, query: "", paletteOpen: false, ...(v === "hidden" ? {} : { hiddenUnlocked: false }) });
  },

  unlockHidden: (pin) => {
    const ok = pin === HIDDEN_PIN;
    if (ok) set({ hiddenUnlocked: true });
    return ok;
  },

  zap: async (delta) => {
    const p = get().player;
    const pl = get().playlist;
    if (!p) return;
    const hid = get().hiddenContent;
    const step = <T extends { id: string }>(list: T[], pick: (x: T) => boolean): T | null => {
      const i = list.findIndex((x) => x.id === p.id);
      if (i < 0) return null;
      for (let k = 1; k < list.length; k++) {
        const c = list[(i + delta * k + list.length * k) % list.length];
        if (pick(c)) return c;
      }
      return null;
    };
    if (p.kind === "live") {
      const list = [...(pl?.live ?? []), ...hid.live].filter((c) => c.group === p.group);
      const next = step(list, () => true);
      if (next) get().playChannel(next);
      return;
    }
    if (p.kind === "movie") {
      const list = [...(pl?.movies ?? []), ...hid.movies].filter((m) => m.group === p.group);
      const next = step(list, (m) => !!m.url);
      if (next) get().playMovie(next);
      return;
    }
    const pid = get().activeProfileId;
    if (!pid || !p.seriesId) return;
    try {
      let detail = get().seriesDetail;
      if (!detail || detail.seriesId !== p.seriesId) detail = await api.getSeriesInfo(pid, p.seriesId, p.name);
      if (get().player?.id !== p.id) return;
      const flat = detail.seasons
        .slice()
        .sort((a, b) => a.season - b.season)
        .flatMap((s) => s.episodes.map((e) => ({ ...e, season: s.season })))
        .filter((e) => !!e.url);
      const i = flat.findIndex((e) => e.season === p.season && e.episode === p.episode);
      const ep = flat[i + delta];
      if (i < 0 || !ep) {
        get().toast("info", delta > 0 ? "Questo era l'ultimo episodio." : "Questo è il primo episodio.");
        return;
      }
      get().openPlayer({
        id: `${detail.seriesId}-s${ep.season}-e${ep.episode}`,
        name: detail.name,
        group: "Serie TV",
        logo: detail.logo,
        url: ep.url,
        kind: "episode",
        streamId: ep.streamId,
        subtitle: `Stagione ${ep.season} · Episodio ${ep.episode}${ep.title ? ` — ${ep.title}` : ""}`,
        plot: ep.plot || detail.plot,
        seriesId: detail.seriesId,
        season: ep.season,
        episode: ep.episode,
        episodeId: ep.id,
      });
    } catch (e) {
      get().toast("error", errText(e));
    }
  },

  setQuery: (q) => set({ query: q }),
  setModal: (m) => set({ modal: m }),
  setPalette: (open) => {
    if (open && isTvDevice()) {
      // Su TV niente palette: si va direttamente alla barra di ricerca.
      const st = get();
      const searchable = ["live", "movies", "series", "favorites", "downloads", "recent", "hidden", "guide"];
      if (!searchable.includes(st.view)) st.setView("live");
      set({ paletteOpen: false });
      window.setTimeout(() => {
        const el = document.getElementById("rommat-search") as HTMLInputElement | null;
        el?.focus();
        el?.select();
      }, 80);
      return;
    }
    set({ paletteOpen: open });
  },

  openPlayer: (item) => {
    const pid = get().activeProfileId;
    let recents = get().recents;
    if (item.kind === "live" && pid && !get().hiddenUnlocked) {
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

  playResume: async (entry) => {
    const pid = get().activeProfileId;
    if (!pid) return;
    if (get().resumeOpening) return;
    if (entry.kind === "movie") {
      const movie = get().playlist?.movies.find((m) => m.id === entry.id);
      if (!movie) {
        get().toast("info", "Film non più disponibile nel catalogo. Sincronizza il profilo e riprova.");
        return;
      }
      get().playMovie(movie);
      return;
    }
    if (!entry.seriesId || entry.season == null || entry.episode == null) return;
    set({ resumeOpening: entry.id });
    try {
      const detail = await api.getSeriesInfo(pid, entry.seriesId, entry.name);
      if (get().activeProfileId !== pid) return;
      const season = detail.seasons.find((s) => s.season === entry.season);
      const episodes = season?.episodes ?? [];
      const ep = episodes.find((e) => e.episode === entry.episode) ?? episodes.find((e) => e.id === entry.episodeId);
      if (!ep || !ep.url) {
        get().toast("info", "Episodio non più disponibile nel catalogo.");
        return;
      }
      const seasonNumber = season?.season ?? ep.season;
      get().openPlayer({
        id: entry.id,
        name: entry.name,
        group: "Serie TV",
        logo: detail.logo ?? entry.logo,
        url: ep.url,
        kind: "episode",
        streamId: ep.streamId,
        subtitle: `Stagione ${seasonNumber} · Episodio ${ep.episode}${ep.title ? ` — ${ep.title}` : ""}`,
        plot: ep.plot || detail.plot,
        seriesId: detail.seriesId,
        season: seasonNumber,
        episode: ep.episode,
        episodeId: ep.id,
      });
    } catch (e) {
      if (get().activeProfileId === pid) get().toast("error", errText(e));
    } finally {
      if (get().resumeOpening === entry.id) set({ resumeOpening: null });
    }
  },

  recordProgress: (profileId, item, position, duration) => {
    if (item.kind !== "movie" && item.kind !== "episode") return;
    if (get().hiddenUnlocked) return;
    if (!Number.isFinite(position) || !Number.isFinite(duration) || duration <= 0) return;
    const pos = Math.max(0, Math.min(position, duration));
    const current = get().activeProfileId === profileId ? get().resume : loadResume(profileId);
    const rest = current.filter((r) => r.id !== item.id);
    const finished = pos < 5 || pos >= duration - 15;
    let next = rest;
    if (!finished) {
      if (item.kind === "episode" && (!item.seriesId || item.season == null || item.episode == null)) return;
      const entry: ResumeEntry = {
        id: item.id,
        kind: item.kind,
        name: item.name,
        logo: item.logo,
        position: pos,
        duration,
        updatedAt: Date.now(),
        seriesId: item.seriesId,
        season: item.season,
        episode: item.episode,
        episodeId: item.episodeId,
        subtitle: item.subtitle,
      };
      next = [entry, ...rest].slice(0, 24);
    }
    lsSet(`rommat:resume:${profileId}`, next);
    if (get().activeProfileId === profileId) set({ resume: next });
  },

  closePlayer: () => set({ player: null, resumeOpening: null }),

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

  loadDownloads: async () => {
    const pid = get().activeProfileId;
    if (!pid || !isTauri()) return;
    try {
      const list = await api.downloadsList();
      if (get().activeProfileId !== pid) return;
      set({ downloads: list });
      if (list.some((d) => d.status === "downloading")) ensureDlPolling();
    } catch {
      /* elenco non disponibile: verrà riletto al prossimo aggiornamento */
    }
  },

  startDownload: async (input) => {
    const pid = get().activeProfileId;
    if (!pid) return;
    try {
      const rec = await api.downloadStart({ ...input, profileId: pid });
      if (get().activeProfileId !== pid) return;
      set((s) => ({ downloads: [rec, ...s.downloads.filter((d) => d.id !== rec.id)] }));
      get().toast("success", "Download avviato: lo trovi nella sezione Offline.");
      ensureDlPolling();
      void get().loadDownloads();
    } catch (e) {
      get().toast("error", errText(e));
    }
  },

  removeDownload: async (id) => {
    try {
      const list = await api.downloadRemove(id);
      set({ downloads: list });
      get().toast("success", "Download rimosso.");
      if (!list.some((d) => d.status === "downloading")) stopDlPolling();
    } catch (e) {
      get().toast("error", errText(e));
    }
  },

  removeRecentResume: (id) => {
    const pid = get().activeProfileId;
    if (!pid) return;
    const next = get().resume.filter((r) => r.id !== id);
    lsSet(`rommat:resume:${pid}`, next);
    set({ resume: next });
    get().toast("info", "Rimosso dai visualizzati di recente.");
  },

  removeRecentLive: (id) => {
    const pid = get().activeProfileId;
    if (!pid) return;
    const next = get().recents.filter((x) => x !== id);
    lsSet(`rommat:recents:${pid}`, next);
    set({ recents: next });
    get().toast("info", "Rimosso dai visualizzati di recente.");
  },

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

function loadResume(profileId: string): ResumeEntry[] {
  const raw = lsGet<ResumeEntry[]>(`rommat:resume:${profileId}`, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (e) =>
        e &&
        (e.kind === "movie" || e.kind === "episode") &&
        typeof e.id === "string" &&
        typeof e.name === "string" &&
        typeof e.position === "number" &&
        Number.isFinite(e.position) &&
        typeof e.duration === "number" &&
        Number.isFinite(e.duration) &&
        e.duration > 0 &&
        e.position > 0 &&
        e.position < e.duration - 5,
    )
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .slice(0, 24);
}
