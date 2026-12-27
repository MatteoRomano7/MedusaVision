import { useEffect, useMemo, useState } from "react";
import {
  CircleAlert,
  FolderDown,
  HardDrive,
  Play,
  RotateCw,
  SearchX,
  Trash2,
} from "lucide-react";
import { Art } from "../components/Art";
import { CatRail, CAT_COLORS, type CatEntry } from "../components/CatRail";
import { EmptyState } from "../components/Bits";
import { useApp } from "../lib/store";
import { fold } from "../lib/format";
import type { DownloadItem } from "../lib/types";

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 MB";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

const FILTERS: Array<{ key: string; label: string; color: string }> = [
  { key: "all", label: "Tutti", color: CAT_COLORS[0] },
  { key: "movie", label: "Film", color: CAT_COLORS[1] },
  { key: "episode", label: "Serie TV", color: CAT_COLORS[2] },
  { key: "done", label: "Completati", color: CAT_COLORS[3] },
  { key: "downloading", label: "In corso", color: CAT_COLORS[4] },
];

export function DownloadsView() {
  const downloads = useApp((s) => s.downloads);
  const loadDownloads = useApp((s) => s.loadDownloads);
  const removeDownload = useApp((s) => s.removeDownload);
  const startDownload = useApp((s) => s.startDownload);
  const openPlayer = useApp((s) => s.openPlayer);
  const query = useApp((s) => s.query);
  const [cat, setCat] = useState("all");

  useEffect(() => {
    void loadDownloads();
  }, [loadDownloads]);

  const cats = useMemo<CatEntry[]>(
    () =>
      FILTERS.map((f) => ({
        ...f,
        count:
          f.key === "all"
            ? downloads.length
            : downloads.filter((d) => (f.key === "done" || f.key === "downloading" ? d.status === f.key : d.kind === f.key)).length,
      })),
    [downloads],
  );

  const filtered = useMemo(() => {
    const q = fold(query.trim());
    return downloads.filter((d) => {
      if (cat === "done" || cat === "downloading") {
        if (d.status !== cat) return false;
      } else if (cat !== "all" && d.kind !== cat) {
        return false;
      }
      if (!q) return true;
      return fold(`${d.name} ${d.subtitle ?? ""}`).includes(q);
    });
  }, [downloads, cat, query]);

  const playLocal = (d: DownloadItem) => {
    const uri = d.path.startsWith("/") || d.path.startsWith("file:") ? (d.path.startsWith("file:") ? d.path : `file://${encodeURI(d.path)}`) : d.path;
    openPlayer({
      id: d.id,
      name: d.name,
      group: "Download offline",
      logo: d.logo ?? undefined,
      url: uri,
      kind: d.kind,
      subtitle: d.subtitle ?? undefined,
      seriesId: d.seriesId ?? undefined,
      season: d.season ?? undefined,
      episode: d.episode ?? undefined,
      episodeId: d.episodeId ?? undefined,
    });
  };

  const retry = (d: DownloadItem) => {
    void startDownload({
      id: d.id,
      kind: d.kind,
      name: d.name,
      logo: d.logo ?? null,
      subtitle: d.subtitle ?? null,
      seriesId: d.seriesId ?? null,
      season: d.season ?? null,
      episode: d.episode ?? null,
      episodeId: d.episodeId ?? null,
    });
  };

  const done = downloads.filter((d) => d.status === "done");
  const usedBytes = done.reduce((n, d) => n + (d.size || 0), 0);

  return (
    <div className="flex h-full min-h-0">
      <CatRail
        eyebrow="OFFLINE"
        title="Download"
        subtitle="I contenuti salvati restano disponibili anche senza connessione."
        cats={cats}
        active={cat}
        onChange={setCat}
        noteTitle="Spazio offline"
        noteText={
          done.length === 0
            ? "Nessun contenuto completato."
            : `${done.length} ${done.length === 1 ? "contenuto" : "contenuti"} · ${fmtBytes(usedBytes)} occupati`
        }
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-5 lg:px-7">
          {downloads.length === 0 ? (
            <EmptyState
              icon={HardDrive}
              title="Nessun download offline"
              text="Apri un film o un episodio e premi il pulsante di download per salvarlo sul dispositivo. I contenuti salvati restano disponibili anche senza connessione."
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="Nessun download trovato"
              text={query ? `Nessun download corrisponde a “${query}”. Modifica la ricerca o scegli un'altra categoria.` : "Nessun download in questa categoria."}
            />
          ) : (
            <div className="mx-auto flex max-w-[980px] flex-col gap-2.5">
              {filtered.map((d) => {
                const pct = d.total && d.total > 0 ? Math.min(100, Math.round((d.received / d.total) * 100)) : null;
                return (
                  <div
                    key={d.id}
                    className="group flex items-center gap-4 rounded-2xl border border-white/[.06] bg-panel/50 p-3.5 transition-all duration-200 hover:border-gold/25 hover:bg-panel2/80"
                  >
                    <div className="relative aspect-[2/3] w-[56px] shrink-0 overflow-hidden rounded-xl border border-white/[.06] bg-panel">
                      <Art src={d.logo ?? undefined} name={d.name} seed={d.id} fit="cover" textClass="text-[15px]" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[14px] font-semibold tracking-tight text-white">{d.name}</span>
                        <span className="shrink-0 rounded-full border border-white/[.08] bg-white/[.04] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-mute">
                          {d.kind === "movie" ? "Film" : "Episodio"}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12px] text-mute">
                        {d.subtitle || (d.kind === "movie" ? "Film" : "Serie TV")}
                      </div>

                      {d.status === "downloading" && (
                        <div className="mt-2.5 max-w-[440px]">
                          <div className="h-1.5 overflow-hidden rounded-full bg-white/[.07]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-gold to-gold2 transition-[width] duration-500"
                              style={{ width: `${pct ?? 12}%` }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center gap-2 text-[11.5px] font-medium text-gold2">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold" />
                            {pct != null
                              ? `Download in corso · ${pct}% · ${fmtBytes(d.received)} / ${fmtBytes(d.total ?? 0)}`
                              : `Download in corso · ${fmtBytes(d.received)}`}
                          </div>
                        </div>
                      )}

                      {d.status === "done" && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-medium text-emerald-300/90">
                          <HardDrive className="h-3.5 w-3.5" /> Disponibile offline · {fmtBytes(d.size)}
                        </div>
                      )}

                      {d.status === "error" && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] font-medium text-red-300/90">
                          <CircleAlert className="h-3.5 w-3.5" /> {d.error || "Download non riuscito."}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {d.status === "done" && (
                        <button
                          type="button"
                          onClick={() => playLocal(d)}
                          className="flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/[.14] px-3.5 py-2 text-[12.5px] font-semibold text-gold2 transition hover:bg-gold/[.22]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" /> Guarda
                        </button>
                      )}
                      {d.status === "error" && (
                        <button
                          type="button"
                          onClick={() => retry(d)}
                          className="flex items-center gap-2 rounded-xl border border-gold/40 bg-gold/[.14] px-3.5 py-2 text-[12.5px] font-semibold text-gold2 transition hover:bg-gold/[.22]"
                        >
                          <RotateCw className="h-3.5 w-3.5" /> Riprova
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void removeDownload(d.id)}
                        title={d.status === "downloading" ? "Annulla download" : "Rimuovi download"}
                        className="grid h-9 w-9 place-items-center rounded-xl border border-white/[.08] bg-white/[.03] text-mute transition hover:border-red-400/40 hover:text-red-300"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {filtered.length > 0 && done.length < downloads.length && (
                <div className="mt-1 flex items-center gap-2 px-1 text-[11.5px] text-mute/70">
                  <FolderDown className="h-3.5 w-3.5" /> I file vengono salvati nella cartella download dell'app.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

