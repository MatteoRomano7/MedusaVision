import { useMemo, useState } from "react";
import { History, Play, Radio, SearchX, Trash2, Tv } from "lucide-react";
import { Art } from "../components/Art";
import { CatRail, CAT_COLORS, type CatEntry } from "../components/CatRail";
import { EmptyState } from "../components/Bits";
import { useApp } from "../lib/store";
import { cx, fmtPosition, fold } from "../lib/format";
import type { Channel, ResumeEntry } from "../lib/types";

type Row =
  | { type: "resume"; key: string; entry: ResumeEntry }
  | { type: "live"; key: string; channel: Channel };

const CATS = [
  { key: "all", label: "Tutti", color: CAT_COLORS[0] },
  { key: "movie", label: "Film", color: CAT_COLORS[1] },
  { key: "episode", label: "Serie TV", color: CAT_COLORS[2] },
  { key: "live", label: "Canali live", color: CAT_COLORS[3] },
];

export function RecentView() {
  const resume = useApp((s) => s.resume);
  const recents = useApp((s) => s.recents);
  const playlist = useApp((s) => s.playlist);
  const query = useApp((s) => s.query);
  const resumeOpening = useApp((s) => s.resumeOpening);
  const playResume = useApp((s) => s.playResume);
  const playChannel = useApp((s) => s.playChannel);
  const removeRecentResume = useApp((s) => s.removeRecentResume);
  const removeRecentLive = useApp((s) => s.removeRecentLive);
  const [cat, setCat] = useState("all");

  const liveRows = useMemo<Row[]>(() => {
    const live = playlist?.live ?? [];
    const byId = new Map(live.map((c) => [c.id, c]));
    return recents.map((id) => byId.get(id)).filter((c): c is Channel => !!c).map((channel) => ({ type: "live" as const, key: `live:${channel.id}`, channel }));
  }, [recents, playlist]);

  const resumeRows = useMemo<Row[]>(
    () =>
      [...resume]
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .map((entry) => ({ type: "resume" as const, key: `res:${entry.id}`, entry })),
    [resume],
  );

  const all = useMemo(() => [...resumeRows, ...liveRows], [resumeRows, liveRows]);

  const cats = useMemo<CatEntry[]>(
    () =>
      CATS.map((c) => ({
        ...c,
        count: c.key === "all" ? all.length : all.filter((r) => r.type === "live" ? c.key === "live" : r.entry.kind === c.key).length,
      })),
    [all],
  );

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return all.filter((r) => {
      if (cat === "live" && r.type !== "live") return false;
      if ((cat === "movie" || cat === "episode") && (r.type !== "resume" || r.entry.kind !== cat)) return false;
      if (!q) return true;
      if (r.type === "live") return fold(`${r.channel.name} ${r.channel.group}`).includes(q);
      return fold(`${r.entry.name} ${r.entry.subtitle ?? ""}`).includes(q);
    });
  }, [all, cat, query]);

  return (
    <div className="flex h-full min-h-0">
      <CatRail
        eyebrow="ATTIVITÀ"
        title="Recenti"
        subtitle="Riprendi un contenuto o rimuovilo dalla lista."
        cats={cats}
        active={cat}
        onChange={setCat}
        noteTitle="Comandi rapidi"
        noteText="Riprendi riparte dal punto in cui avevi lasciato; Rimuovi toglie solo la voce dall'elenco."
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-5 lg:px-7">
          {all.length === 0 ? (
            <EmptyState
              icon={History}
              title="Nessun visualizzato di recente"
              text="I film, gli episodi e i canali live che apri compariranno qui, pronti da riprendere o da rimuovere dalla lista."
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="Nessun risultato"
              text={query ? `Nessun visualizzato corrisponde a “${query}”. Modifica la ricerca o scegli un'altra categoria.` : "Nessun visualizzato in questa categoria."}
            />
          ) : (
            <div className="mx-auto flex max-w-[980px] flex-col gap-2.5">
              {filtered.map((r) => {
                if (r.type === "live") {
                  const ch = r.channel;
                  return (
                    <div
                      key={r.key}
                      className="group flex items-center gap-4 rounded-2xl border border-white/[.06] bg-panel/50 p-3.5 transition-all duration-200 hover:border-gold/25 hover:bg-panel2/80"
                    >
                      <div className="relative aspect-video w-[96px] shrink-0 overflow-hidden rounded-xl border border-white/[.06] bg-panel">
                        <Art src={ch.logo} name={ch.name} seed={ch.id} fit="contain" textClass="text-[17px]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[14px] font-semibold tracking-tight text-white">{ch.name}</span>
                          <span className="shrink-0 rounded-full border border-white/[.08] bg-white/[.04] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-mute">
                            Live
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-mute">
                          <Radio className="h-3.5 w-3.5 text-gold/70" /> {ch.group || "Senza categoria"}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => playChannel(ch)}
                          className="flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/[.14] px-3.5 py-2 text-[12.5px] font-semibold text-gold2 transition hover:bg-gold/[.22]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" /> Guarda
                        </button>
                        <button
                          type="button"
                          onClick={() => removeRecentLive(ch.id)}
                          title="Rimuovi dalla lista"
                          className="grid h-9 w-9 place-items-center rounded-xl border border-white/[.08] bg-white/[.03] text-mute transition hover:border-red-400/40 hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                }

                const e = r.entry;
                const pct = e.duration > 0 ? Math.min(100, Math.max(0, (e.position / e.duration) * 100)) : 0;
                const opening = resumeOpening === e.id;
                return (
                  <div
                    key={r.key}
                    className="group flex items-center gap-4 rounded-2xl border border-white/[.06] bg-panel/50 p-3.5 transition-all duration-200 hover:border-gold/25 hover:bg-panel2/80"
                  >
                    <div className="relative aspect-[2/3] w-[56px] shrink-0 overflow-hidden rounded-xl border border-white/[.06] bg-panel">
                      <Art src={e.logo} name={e.name} seed={e.id} fit="cover" textClass="text-[15px]" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[14px] font-semibold tracking-tight text-white">{e.name}</span>
                        <span className="shrink-0 rounded-full border border-white/[.08] bg-white/[.04] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-mute">
                          {e.kind === "movie" ? "Film" : "Episodio"}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-mute">
                        {e.subtitle || (e.kind === "movie" ? "Film" : `Stagione ${e.season ?? ""} · Episodio ${e.episode ?? ""}`)}
                      </div>
                      <div className="mt-2.5 max-w-[440px]">
                        <div className="h-1.5 overflow-hidden rounded-full bg-white/[.07]">
                          <div className="h-full rounded-full bg-gradient-to-r from-gold to-gold2" style={{ width: `${pct}%` }} />
                        </div>
                        <div className="mt-1.5 text-[11.5px] font-medium text-gold2/90">
                          Riprendi da {fmtPosition(e.position)} · {Math.round(pct)}% visto
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={!!resumeOpening}
                        onClick={() => void playResume(e)}
                        className={cx(
                          "flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/[.14] px-3.5 py-2 text-[12.5px] font-semibold text-gold2 transition hover:bg-gold/[.22]",
                          opening && "opacity-70",
                        )}
                      >
                        {opening ? (
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
                        ) : (
                          <Tv className="h-3.5 w-3.5" />
                        )}
                        {opening ? "Apro…" : "Riprendi"}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRecentResume(e.id)}
                        title="Rimuovi dalla lista"
                        className="grid h-9 w-9 place-items-center rounded-xl border border-white/[.08] bg-white/[.03] text-mute transition hover:border-red-400/40 hover:text-red-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
