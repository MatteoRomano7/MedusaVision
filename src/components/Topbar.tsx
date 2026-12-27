import { RefreshCw, Search, X } from "lucide-react";
import { useApp } from "../lib/store";
import { cx } from "../lib/format";
import type { View } from "../lib/types";

const TITLES: Record<View, string> = {
  home: "Panoramica",
  live: "Canali Live",
  movies: "Film",
  series: "Serie TV",
  favorites: "Preferiti",
  guide: "Guida EPG",
  multistream: "Multistream",
  downloads: "Download offline",
  recent: "Recenti",
  hidden: "Categorie nascoste",
  settings: "Impostazioni",
};

const PLACEHOLDERS: Partial<Record<View, string>> = {
  live: "Cerca canale o gruppo…",
  movies: "Cerca film o categoria…",
  series: "Cerca serie o categoria…",
  favorites: "Cerca nei preferiti…",
  downloads: "Cerca tra i download…",
  recent: "Cerca nei visualizzati…",
  hidden: "Cerca nelle categorie nascoste…",
  guide: "Cerca canale o gruppo…",
};

export function Topbar() {
  const view = useApp((s) => s.view);
  const query = useApp((s) => s.query);
  const setQuery = useApp((s) => s.setQuery);
  const playlist = useApp((s) => s.playlist);
  const favorites = useApp((s) => s.favorites);
  const profile = useApp((s) => s.profiles.find((p) => p.id === s.activeProfileId) ?? null);
  const syncing = useApp((s) => s.syncing);
  const syncProfile = useApp((s) => s.syncProfile);
  const setPalette = useApp((s) => s.setPalette);
  const downloads = useApp((s) => s.downloads);
  const resume = useApp((s) => s.resume);
  const recents = useApp((s) => s.recents);

  const groups = (key: "live" | "movies" | "series") => {
    const list = playlist?.[key] ?? [];
    const set = new Set<string>();
    for (const it of list) set.add(it.group || "Senza categoria");
    return set.size;
  };

  let subtitle = "";
  if (view === "home" && profile) {
    subtitle = `${profile.kind === "xtream" ? "Xtream Codes" : "Playlist M3U"} · ${profile.name}`;
  } else if (view === "live" && playlist) {
    subtitle = `${playlist.live.length} canali · ${groups("live")} gruppi`;
  } else if (view === "movies" && playlist) {
    subtitle = `${playlist.movies.length} film · ${groups("movies")} categorie`;
  } else if (view === "series" && playlist) {
    subtitle = playlist.series.length ? `${playlist.series.length} serie · ${groups("series")} categorie` : "Solo profili Xtream";
  } else if (view === "guide" && playlist) {
    subtitle = `${playlist.live.length} canali in palinsesto`;
  } else if (view === "favorites") {
    subtitle = `${favorites.channels.length + favorites.movies.length + favorites.series.length} elementi salvati`;
  } else if (view === "multistream") {
    subtitle = "Fino a 4 flussi in contemporanea";
  } else if (view === "downloads") {
    const done = downloads.filter((d) => d.status === "done").length;
    const active = downloads.filter((d) => d.status === "downloading").length;
    subtitle = downloads.length === 0 ? "Nessun contenuto offline" : `${done} disponibili offline${active ? ` · ${active} in corso` : ""}`;
  } else if (view === "recent") {
    subtitle = `${resume.length + recents.length} visualizzati di recente`;
  } else if (view === "hidden") {
    subtitle = "Protette da codice";
  } else if (view === "settings") {
    subtitle = "Profili, sorgenti e scorciatoie";
  }

  const placeholder = PLACEHOLDERS[view];
  const showSearch = Boolean(placeholder);

  return (
    <header className="flex h-[74px] shrink-0 items-center justify-between gap-5 border-b border-white/[.05] px-7">
      <div className="min-w-0">
        <h1 className="truncate text-[21px] font-semibold tracking-tight text-white">{TITLES[view]}</h1>
        {subtitle && <p className="mt-0.5 truncate text-[12px] text-mute">{subtitle}</p>}
      </div>

      <div className="flex items-center gap-2.5">
        {showSearch && (
          <div className="relative hidden lg:block">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mute/70" />
            <input
              id="rommat-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              spellCheck={false}
              autoComplete="off"
              className="h-10 w-[300px] rounded-xl border border-white/[.08] bg-white/[.04] pl-10 pr-9 text-[13px] text-white placeholder:text-mute/60 transition focus:border-gold/40 focus:bg-white/[.06] focus:shadow-[0_0_0_3px_rgba(246,193,119,0.08)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Cancella ricerca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-mute hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {view !== "settings" && profile && (
          <button
            type="button"
            onClick={() => void syncProfile()}
            disabled={syncing}
            title="Sincronizza la sorgente"
            className="flex h-10 items-center gap-2 rounded-xl border border-white/[.08] bg-white/[.04] px-3.5 text-[12.5px] font-medium text-white/85 transition hover:border-gold/30 hover:text-gold disabled:opacity-50"
          >
            <RefreshCw className={cx("h-4 w-4", syncing && "spin")} />
            {syncing ? "Sincronizzo…" : "Sincronizza"}
          </button>
        )}

        <button
          type="button"
          onClick={() => setPalette(true)}
          title="Tavolozza comandi (Ctrl+K)"
          className="flex h-10 items-center gap-2 rounded-xl border border-gold/25 bg-gold/[.08] px-3.5 text-[12.5px] font-medium text-gold2 transition hover:bg-gold/[.15]"
        >
          <span>Comandi</span>
          <kbd className="hidden rounded-md border border-gold/25 bg-black/30 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-gold/90 lg:inline-block">Ctrl K</kbd>
        </button>
      </div>
    </header>
  );
}
