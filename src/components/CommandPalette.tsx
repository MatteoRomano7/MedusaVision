import { useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  CalendarClock,
  Clapperboard,
  Download,
  History,
  Lock,
  LayoutDashboard,
  LayoutGrid,
  MonitorPlay,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Star,
  Tv,
  UserRound,
} from "lucide-react";
import { useApp } from "../lib/store";
import { cx, fold } from "../lib/format";
import type { Channel, View, VodItem } from "../lib/types";

interface Cmd {
  id: string;
  group: string;
  title: string;
  sub?: string;
  icon: ComponentType<{ className?: string }>;
  hint?: string;
  run: () => void;
}

const VIEW_CMDS: Array<{ view: View; title: string; sub: string; icon: ComponentType<{ className?: string }>; keys: string }> = [
  { view: "home", title: "Home", sub: "Panoramica, ultimi canali e in evidenza", icon: LayoutDashboard, keys: "home panorama" },
  { view: "live", title: "Canali Live", sub: "Tutti i canali della playlist", icon: Tv, keys: "live tv canali televisione diretta" },
  { view: "movies", title: "Film", sub: "Catalogo film on demand", icon: Clapperboard, keys: "film movie vod cinema" },
  { view: "series", title: "Serie TV", sub: "Stagioni ed episodi", icon: MonitorPlay, keys: "serie tv show stagioni episodi" },
  { view: "guide", title: "Guida EPG", sub: "Palinsesto e programmi in onda", icon: CalendarClock, keys: "guida epg palinsesto programmi orari" },
  { view: "favorites", title: "Preferiti", sub: "Canali, film e serie salvati", icon: Star, keys: "preferiti salvati stella" },
  { view: "multistream", title: "Multistream", sub: "Fino a quattro flussi contemporanei", icon: LayoutGrid, keys: "multistream multi stream flussi finestre" },
  { view: "downloads", title: "Download offline", sub: "Contenuti salvati per la visione offline", icon: Download, keys: "download offline scaricati salvati" },
  { view: "recent", title: "Recenti", sub: "Riprendi o rimuovi i visualizzati di recente", icon: History, keys: "recenti visualizzati cronologia riprendi" },
  { view: "hidden", title: "Categorie nascoste", sub: "Live, film e serie protetti da codice", icon: Lock, keys: "nascoste categorie xxx adulti codice pin" },
  { view: "settings", title: "Impostazioni", sub: "Profili, sorgenti e credenziali", icon: Settings, keys: "impostazioni profili sorgenti configurazione" },
];

/** Cerca nel catalogo titoli che iniziano con il testo, poi quelli che lo contengono. */
function pickFromCatalog<T>(
  items: T[],
  needle: string,
  limit: number,
  haystack: (it: T) => string,
  make: (it: T, group: string) => Cmd,
  group: string,
): Cmd[] {
  const starts: Cmd[] = [];
  const contains: Cmd[] = [];
  for (const it of items) {
    const h = folds(haystack(it));
    if (h.startsWith(needle)) {
      if (starts.length < limit) starts.push(make(it, group));
    } else if (h.includes(needle) && starts.length + contains.length < limit) {
      contains.push(make(it, group));
    }
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

const folds = (s: string) => fold(s);

export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen);
  const setPalette = useApp((s) => s.setPalette);
  const setView = useApp((s) => s.setView);
  const setModal = useApp((s) => s.setModal);
  const playlist = useApp((s) => s.playlist);
  const profiles = useApp((s) => s.profiles);
  const activeProfileId = useApp((s) => s.activeProfileId);
  const syncProfile = useApp((s) => s.syncProfile);
  const syncing = useApp((s) => s.syncing);
  const activate = useApp((s) => s.activate);
  const playChannel = useApp((s) => s.playChannel);
  const playMovie = useApp((s) => s.playMovie);
  const openSeries = useApp((s) => s.openSeries);

  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setQ("");
    setIdx(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => {
      window.clearTimeout(t);
      const opener = openerRef.current;
      openerRef.current = null;
      if (opener?.isConnected) {
        requestAnimationFrame(() => opener.focus({ preventScroll: true }));
      }
    };
  }, [open]);

  // Comandi statici: navigazione, azioni e profili.
  const cmds = useMemo<Cmd[]>(() => {
    if (!open) return [];
    const close = () => setPalette(false);
    const list: Cmd[] = [];

    for (const v of VIEW_CMDS) {
      list.push({
        id: `view-${v.view}`,
        group: "Vai a",
        title: v.title,
        sub: v.sub,
        icon: v.icon,
        hint: v.keys,
        run: () => {
          close();
          setView(v.view);
        },
      });
    }

    list.push({
      id: "action-sync",
      group: "Azioni",
      title: syncing ? "Sincronizzazione in corso…" : "Sincronizza il profilo attivo",
      sub: "Riscarica canali, film, serie e palinsesto dalla sorgente",
      icon: RefreshCw,
      hint: "aggiorna sync ricarica",
      run: () => {
        close();
        void syncProfile();
      },
    });
    list.push({
      id: "action-add",
      group: "Azioni",
      title: "Nuovo profilo",
      sub: "Aggiungi una playlist M3U o un accesso Xtream Codes",
      icon: Plus,
      hint: "aggiungi nuovo profilo m3u xtream",
      run: () => {
        close();
        setModal("add");
      },
    });
    if (activeProfileId) {
      list.push({
        id: "action-edit",
        group: "Azioni",
        title: "Modifica profilo attivo",
        sub: "Cambia nome, host, porta o guida EPG",
        icon: Pencil,
        hint: "modifica imposta profilo",
        run: () => {
          close();
          setModal("edit");
        },
      });
    }
    list.push({
      id: "action-settings",
      group: "Azioni",
      title: "Gestisci profili e sorgenti",
      sub: "Apri le impostazioni complete",
      icon: Settings,
      hint: "impostazioni gestisci elimina profili",
      run: () => {
        close();
        setView("settings");
      },
    });

    for (const p of profiles) {
      list.push({
        id: `profile-${p.id}`,
        group: "Profili",
        title: p.name,
        sub:
          p.id === activeProfileId
            ? "Profilo attivo"
            : p.kind === "xtream"
              ? "Xtream Codes · passa a questo profilo"
              : "Playlist M3U · passa a questo profilo",
        icon: UserRound,
        hint: `profilo ${p.name} ${p.kind}`,
        run: () => {
          close();
          if (p.id !== activeProfileId) void activate(p.id);
        },
      });
    }
    return list;
  }, [open, syncing, activeProfileId, profiles, setPalette, setView, setModal, syncProfile, activate]);

  const staticResults = useMemo(() => {
    const needle = fold(q.trim());
    if (!needle) return cmds;
    const scored: Array<{ c: Cmd; score: number }> = [];
    for (const c of cmds) {
      const t = fold(c.title);
      const h = fold(c.hint ?? "");
      const s = fold(c.sub ?? "");
      let score = -1;
      if (t.startsWith(needle)) score = 100;
      else if (t.includes(needle)) score = 80;
      else if (h.includes(needle)) score = 50;
      else if (s.includes(needle)) score = 30;
      if (score >= 0) scored.push({ c, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((x) => x.c);
  }, [cmds, q]);

  // Risultati dal catalogo locale: al massimo 6 canali, 4 film, 4 serie.
  const catalogResults = useMemo<Cmd[]>(() => {
    const needle = fold(q.trim());
    if (!needle || !playlist) return [];
    const close = () => setPalette(false);
    const out: Cmd[] = [];

    out.push(
      ...pickFromCatalog<Channel>(
        playlist.live,
        needle,
        6,
        (c) => `${c.name} ${c.group}`,
        (c, group) => ({
          id: `live-${c.id}`,
          group,
          title: c.name,
          sub: c.group || "Senza categoria",
          icon: Tv,
          run: () => {
            close();
            playChannel(c);
          },
        }),
        "Canali",
      ),
    );
    out.push(
      ...pickFromCatalog<VodItem>(
        playlist.movies,
        needle,
        4,
        (m) => `${m.name} ${m.group}`,
        (m, group) => ({
          id: `movie-${m.id}`,
          group,
          title: m.name,
          sub: m.group || "Senza categoria",
          icon: Clapperboard,
          run: () => {
            close();
            playMovie(m);
          },
        }),
        "Film",
      ),
    );
    out.push(
      ...pickFromCatalog<VodItem>(
        playlist.series,
        needle,
        4,
        (s) => `${s.name} ${s.group}`,
        (s, group) => ({
          id: `series-${s.id}`,
          group,
          title: s.name,
          sub: s.group || "Senza categoria",
          icon: MonitorPlay,
          run: () => {
            close();
            void openSeries(s);
          },
        }),
        "Serie",
      ),
    );
    return out;
  }, [playlist, q, setPalette, playChannel, playMovie, openSeries]);

  const results = useMemo(() => [...staticResults, ...catalogResults], [staticResults, catalogResults]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const el = document.getElementById(`pal-item-${idx}`);
    el?.scrollIntoView({ block: "nearest" });
  }, [idx, open, results]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setPalette(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setPalette]);

  if (!open) return null;

  const execute = (c: Cmd | undefined) => {
    if (c) c.run();
  };

  const onInputKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      if (results.length === 0) return;
      setIdx((i) => (e.shiftKey ? (i - 1 + results.length) % results.length : (i + 1) % results.length));
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length === 0) return;
      setIdx((i) =>
        e.key === "ArrowDown" ? (i + 1) % results.length : (i - 1 + results.length) % results.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      execute(results[idx]);
    } else if (e.key === "Home") {
      setIdx(0);
    } else if (e.key === "End") {
      setIdx(Math.max(0, results.length - 1));
    }
  };

  let lastGroup = "";

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center px-4 pt-[10vh]">
      <div className="anim-fade absolute inset-0 bg-black/70 backdrop-blur-md" onClick={() => setPalette(false)} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tavolozza dei comandi"
        className="anim-pop relative flex max-h-[72vh] w-full max-w-[620px] flex-col overflow-hidden rounded-3xl border border-white/[.11] bg-[#0b0b0b]/95 shadow-[0_40px_140px_-20px_rgba(0,0,0,1),0_0_0_1px_rgba(255,255,255,0.05)] backdrop-blur-2xl"
      >
        <div className="flex items-center gap-3 border-b border-white/[.07] py-3.5 pl-5 pr-4">
          <Search className="h-[18px] w-[18px] shrink-0 text-gold" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onInputKey}
            placeholder="Cerca una sezione, un canale, un film, una serie o un comando…"
            className="min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-mute/50"
            spellCheck={false}
            autoComplete="off"
          />
          <kbd className="hidden shrink-0 rounded-lg border border-white/10 bg-white/[.05] px-2 py-1 text-[10px] font-medium text-mute sm:block">Esc</kbd>
        </div>

        <div ref={listRef} className="no-scrollbar min-h-[120px] flex-1 overflow-y-auto px-2 py-2">
          {results.length === 0 ? (
            <div className="px-4 py-10 text-center text-[13px] text-mute">
              Nessun comando o risultato per <span className="text-white/85">“{q}”</span>.
              <div className="mt-1 text-[11.5px] text-mute/60">Prova con “film”, “live”, “profilo”, “sincronizza” oppure il nome di un canale.</div>
            </div>
          ) : (
            results.map((c, i) => {
              const showHeader = c.group !== lastGroup;
              lastGroup = c.group;
              const Icon = c.icon;
              const active = i === idx;
              return (
                <div key={c.id}>
                  {showHeader && (
                    <div className="flex items-center gap-2 px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-[0.2em] text-mute/50">
                      {c.group}
                      {c.group === "Canali" && <span className="font-normal normal-case tracking-normal text-mute/40">max 6 risultati</span>}
                    </div>
                  )}
                  <button
                    id={`pal-item-${i}`}
                    type="button"
                    onMouseMove={() => setIdx(i)}
                    onClick={() => execute(c)}
                    className={cx(
                      "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                      active ? "bg-gradient-to-r from-gold/[.16] to-gold/[.04]" : "hover:bg-white/[.04]",
                    )}
                  >
                    <span
                      className={cx(
                        "grid h-8 w-8 shrink-0 place-items-center rounded-lg border",
                        active ? "border-gold/35 bg-gold/[.14] text-gold" : "border-white/[.07] bg-white/[.04] text-white/70",
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cx("block truncate text-[13px] font-semibold", active ? "text-white" : "text-white/90")}>{c.title}</span>
                      {c.sub && <span className="mt-0.5 block truncate text-[11px] text-mute/70">{c.sub}</span>}
                    </span>
                    {active && <span className="shrink-0 rounded-lg border border-gold/30 bg-gold/[.1] px-2 py-0.5 text-[10px] font-semibold text-gold">Invio ↵</span>}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[.06] px-5 py-2.5 text-[10.5px] text-mute/60">
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-white/10 bg-white/[.04] px-1.5 py-0.5">Tab</kbd> scorri i risultati
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-white/10 bg-white/[.04] px-1.5 py-0.5">Invio</kbd> apri
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-white/10 bg-white/[.04] px-1.5 py-0.5">Esc</kbd> chiudi
          </span>
          <span className="ml-auto hidden items-center gap-1.5 sm:flex">oppure clicca un risultato</span>
        </div>
      </div>
    </div>
  );
}
