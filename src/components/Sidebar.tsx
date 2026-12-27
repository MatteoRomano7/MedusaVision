import { useEffect, useRef, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronDown,
  Download,
  Film,
  History,
  Home,
  Lock,
  LayoutGrid,
  MonitorPlay,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  Tv,
} from "lucide-react";
import { Logo } from "./Logo";
import { useApp } from "../lib/store";
import { cx } from "../lib/format";
import type { View } from "../lib/types";
import { version as appVersion } from "../../package.json";

const NAV: Array<{ view: View; label: string; icon: typeof Home; countKey?: "live" | "movies" | "series" | "fav" | "downloads" | "recent" }> = [
  { view: "home", label: "Panoramica", icon: Home },
  { view: "live", label: "Canali Live", icon: Tv, countKey: "live" },
  { view: "movies", label: "Film", icon: Film, countKey: "movies" },
  { view: "series", label: "Serie TV", icon: MonitorPlay, countKey: "series" },
  { view: "guide", label: "Guida EPG", icon: CalendarClock },
  { view: "multistream", label: "Multistream", icon: LayoutGrid },
  { view: "favorites", label: "Preferiti", icon: Star, countKey: "fav" },
  { view: "downloads", label: "Download offline", icon: Download, countKey: "downloads" },
  { view: "recent", label: "Recenti", icon: History, countKey: "recent" },
  { view: "hidden", label: "Categorie nascoste", icon: Lock },
];

export function Sidebar() {
  const view = useApp((s) => s.view);
  const setView = useApp((s) => s.setView);
  const profiles = useApp((s) => s.profiles);
  const activeId = useApp((s) => s.activeProfileId);
  const playlist = useApp((s) => s.playlist);
  const favorites = useApp((s) => s.favorites);
  const downloads = useApp((s) => s.downloads);
  const resumeCount = useApp((s) => s.resume.length);
  const recentsCount = useApp((s) => s.recents.length);
  const activate = useApp((s) => s.activate);
  const setModal = useApp((s) => s.setModal);
  const setPalette = useApp((s) => s.setPalette);
  const syncProfile = useApp((s) => s.syncProfile);
  const syncing = useApp((s) => s.syncing);

  const active = profiles.find((p) => p.id === activeId) ?? null;
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const count = (key?: string) => {
    if (!key) return null;
    if (key === "live") return playlist?.live.length ?? 0;
    if (key === "movies") return playlist?.movies.length ?? 0;
    if (key === "series") return playlist?.series.length ?? 0;
    if (key === "fav") return favorites.channels.length + favorites.movies.length + favorites.series.length;
    if (key === "downloads") return downloads.filter((d) => d.status === "done").length;
    if (key === "recent") return resumeCount + recentsCount;
    return null;
  };

  return (
    <aside className="relative z-20 flex h-full w-[236px] shrink-0 flex-col border-r border-white/[.06] bg-ink2/70 px-3.5 pb-4 pt-5 backdrop-blur-xl">
      <div className="px-2">
        <Logo />
      </div>

      {/* Selettore profilo */}
      <div className="relative mt-6" ref={menuRef}>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="group flex w-full items-center gap-2.5 rounded-2xl border border-white/[.07] bg-white/[.035] px-3 py-2.5 text-left transition hover:border-gold/30 hover:bg-white/[.06]"
          title="Cambia profilo"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold/30 to-violet/30 text-[13px] font-bold text-white">
            {(active?.name ?? "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold text-white">{active?.name ?? "Nessun profilo"}</span>
            <span className="block truncate text-[10.5px] uppercase tracking-wider text-mute/80">
              {active ? (active.kind === "xtream" ? "Xtream Codes" : "Playlist M3U") : "—"}
            </span>
          </span>
          <ChevronDown className={cx("h-4 w-4 shrink-0 text-mute transition-transform", open && "rotate-180")} />
        </button>

        {open && (
          <div className="anim-pop absolute left-0 right-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-2xl border border-white/10 bg-[#14141f] p-1.5 shadow-2xl shadow-black/70">
            <div className="max-h-[260px] overflow-y-auto">
              {profiles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (p.id !== activeId) void activate(p.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-white/85 transition hover:bg-white/[.07]"
                >
                  <span className="grid h-6 w-6 place-items-center rounded-lg bg-white/[.07] text-[10.5px] font-bold">
                    {p.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  {p.id === activeId && <Check className="h-3.5 w-3.5 text-gold" />}
                </button>
              ))}
            </div>
            <div className="my-1.5 h-px bg-white/[.07]" />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setModal("add");
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-gold transition hover:bg-gold/10"
            >
              <Plus className="h-3.5 w-3.5" /> Nuovo profilo
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setView("settings");
              }}
              className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[12.5px] text-white/70 transition hover:bg-white/[.07] hover:text-white"
            >
              <Settings className="h-3.5 w-3.5" /> Gestisci profili
            </button>
          </div>
        )}
      </div>

      {/* Navigazione */}
      <nav className="mt-6 flex flex-1 flex-col gap-1 overflow-y-auto">
        <button
          type="button"
          onClick={() => setPalette(true)}
          className="group mb-2 flex w-full items-center gap-3 rounded-xl border border-gold/20 bg-gold/[.07] px-3 py-2.5 text-[13.5px] font-medium text-gold2 transition hover:bg-gold/[.14]"
          title="Cerca canali, film e serie"
        >
          <Search className="h-[18px] w-[18px] shrink-0 text-gold" />
          <span className="flex-1 text-left">Cerca</span>
          <kbd className="rounded-md border border-gold/25 bg-black/25 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-gold/85">Ctrl K</kbd>
        </button>
        <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-mute/60">Naviga</div>
        {NAV.map((item) => {
          const Icon = item.icon;
          const isActive = view === item.view;
          const n = count(item.countKey);
          return (
            <button
              key={item.view}
              type="button"
              onClick={() => setView(item.view)}
              className={cx(
                "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all duration-200",
                isActive
                  ? "bg-gradient-to-r from-gold/[.16] via-gold/[.07] to-transparent text-gold2 shadow-[inset_0_0_0_1px_rgba(246,193,119,0.22)]"
                  : "text-mute hover:bg-white/[.045] hover:text-white",
              )}
            >
              <Icon className={cx("h-[18px] w-[18px] shrink-0 transition", isActive ? "text-gold" : "text-mute/80 group-hover:text-white")} />
              <span className="flex-1 text-left">{item.label}</span>
              {item.countKey && (
                <span className={cx("text-[11px] tabular-nums", isActive ? "text-gold/80" : "text-mute/50")}>{n}</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="mt-4 flex flex-col gap-2 border-t border-white/[.06] pt-4">
        <button
          type="button"
          onClick={() => setPalette(true)}
          className="flex items-center justify-between rounded-xl border border-white/[.07] bg-white/[.03] px-3 py-2 text-[12px] text-mute transition hover:border-gold/25 hover:text-white"
          title="Apri la tavolozza comandi"
        >
          <span className="flex items-center gap-2">
            <span className="text-gold">✦</span> Comandi rapidi
          </span>
          <kbd className="rounded-md border border-white/10 bg-white/[.06] px-1.5 py-0.5 font-sans text-[10px] font-semibold text-white/80">Ctrl K</kbd>
        </button>
        <button
          type="button"
          onClick={() => setView("settings")}
          className={cx(
            "flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition",
            view === "settings" ? "bg-white/[.07] text-white" : "text-mute hover:bg-white/[.045] hover:text-white",
          )}
        >
          <Settings className="h-[17px] w-[17px]" /> Impostazioni
        </button>
        <div className="flex items-center justify-between px-3 pt-1 text-[10px] text-mute/45">
          <span>ROMMAT TV {appVersion}</span>
          {active && (
            <button
              type="button"
              onClick={() => void syncProfile()}
              disabled={syncing}
              title="Sincronizza la sorgente"
              className="rounded-md p-1 text-mute/60 transition hover:bg-white/[.07] hover:text-gold disabled:opacity-50"
            >
              <RefreshCw className={cx("h-3.5 w-3.5", syncing && "spin")} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
