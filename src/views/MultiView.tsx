import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CircleStop,
  Link2,
  LoaderCircle,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { createTauriVideoClient } from "@get-air/video-tauri";
import type { VideoController } from "@get-air/video";
import { api, errText } from "../lib/api";
import { cx } from "../lib/format";
import { useApp } from "../lib/store";
import { preferredEngine } from "../lib/tv";

const MAX_PANES = 4;

interface MultiPane {
  id: string;
  url: string;
  title: string;
  headers: Record<string, string>;
  userAgent: string | null;
}

function titleFromUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const parts = u.pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1];
    if (last) {
      const clean = decodeURIComponent(last.split("?")[0]).replace(/\.(m3u8?|mpd|mp4|webm|mkv|ts)$/i, "");
      if (clean) return clean.replace(/[-_]+/g, " ");
    }
    return u.hostname.replace(/^www\./, "");
  } catch {
    return raw;
  }
}

function StreamPane({
  pane,
  wide,
  onRemove,
}: {
  pane: MultiPane;
  wide: boolean;
  onRemove: (id: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const ctrlRef = useRef<VideoController | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const toast = useApp((s) => s.toast);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    let cancelled = false;
    let controller: VideoController | null = null;
    const unsubs: Array<() => void> = [];
    setStatus("loading");
    setError(null);
    setPlaying(true);

    const onResize = () => ctrlRef.current?.refreshLayout();
    const ro = new ResizeObserver(onResize);
    ro.observe(el);

    void (async () => {
      try {
        const client = createTauriVideoClient();
        const c = await client.attach(el, {
          source: {
            uri: pane.url,
            headers: Object.keys(pane.headers).length ? pane.headers : undefined,
            userAgent: pane.userAgent ?? undefined,
          },
          backend: "tauri",
          backendOptions: { tauri: { engine: preferredEngine() } },
          surfaceMode: "transparent-canvas",
        });
        if (cancelled) {
          void c.destroy().catch(() => {});
          return;
        }
        controller = c;
        ctrlRef.current = c;
        unsubs.push(
          c.on("timeupdate", () => {
            if (!cancelled) setStatus("ready");
          }),
        );
        unsubs.push(
          c.on("error", (e) => {
            if (cancelled) return;
            setError(e.detail?.message || "Errore durante la riproduzione dello stream.");
            setStatus("error");
            setPlaying(false);
          }),
        );
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            if (!cancelled) c.refreshLayout();
          });
        });
        try {
          await c.play();
        } catch (e) {
          if (!cancelled) {
            setError(errText(e));
            setStatus("error");
            setPlaying(false);
          }
        }
      } catch (e) {
        if (cancelled) return;
        setError(errText(e));
        setStatus("error");
        setPlaying(false);
      }
    })();

    return () => {
      cancelled = true;
      ro.disconnect();
      for (const u of unsubs) {
        try {
          u();
        } catch {
          /* ignora */
        }
      }
      ctrlRef.current = null;
      if (controller) void controller.destroy().catch(() => {});
    };
  }, [pane.id, pane.url, pane.headers, pane.userAgent, reloadKey]);

  const togglePlay = useCallback(async () => {
    const c = ctrlRef.current;
    if (!c) return;
    try {
      if (playing) {
        c.pause();
        setPlaying(false);
      } else {
        await c.play();
        setPlaying(true);
      }
    } catch (e) {
      toast("error", errText(e));
    }
  }, [playing, toast]);

  const toggleMute = useCallback(async () => {
    const c = ctrlRef.current;
    if (!c) return;
    const next = !muted;
    try {
      await c.setVolume(next ? 0 : 1);
      setMuted(next);
    } catch (e) {
      toast("error", errText(e));
    }
  }, [muted, toast]);

  return (
    <section
      className={cx(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-white/[.08] bg-[#0d0d14] shadow-[0_12px_40px_rgba(0,0,0,0.28)]",
        wide && "col-span-2",
      )}
    >
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-white/[.06] px-3">
        <span
          className={cx(
            "h-1.5 w-1.5 shrink-0 rounded-full",
            status === "ready" ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,.8)]" : status === "error" ? "bg-red-400" : "animate-pulse bg-gold",
          )}
        />
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-white/90" title={pane.title}>
          {pane.title}
        </span>
        <span className="shrink-0 text-[9.5px] font-semibold uppercase tracking-[0.16em] text-mute/60">
          {status === "ready" ? "Live" : status === "loading" ? "Carico" : "Errore"}
        </span>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
        <video ref={videoRef} className="absolute inset-0 h-full w-full bg-black" playsInline />
      </div>

      <footer className="flex h-12 shrink-0 items-center gap-1.5 border-t border-white/[.06] px-2.5">
        {status === "error" ? (
          <>
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-300" />
            <span className="min-w-0 flex-1 truncate text-[11px] text-red-200/85" title={error ?? undefined}>
              {error}
            </span>
          </>
        ) : status === "loading" ? (
          <>
            <LoaderCircle className="h-3.5 w-3.5 shrink-0 animate-spin text-gold" />
            <span className="min-w-0 flex-1 truncate text-[11px] text-mute">Apro e carico lo stream…</span>
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 truncate text-[10.5px] text-mute/65">Flusso attivo</span>
          </>
        )}
        <button
          type="button"
          onClick={() => void togglePlay()}
          disabled={status === "error"}
          title={playing ? "Pausa" : "Riprendi"}
          aria-label={playing ? "Pausa" : "Riprendi"}
          className="grid h-8 w-8 place-items-center rounded-lg text-white/80 transition hover:bg-white/[.08] hover:text-gold disabled:opacity-35"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
        </button>
        <button
          type="button"
          onClick={() => void toggleMute()}
          disabled={status === "error"}
          title={muted ? "Riattiva audio" : "Silenzia"}
          aria-label={muted ? "Riattiva audio" : "Silenzia"}
          className="grid h-8 w-8 place-items-center rounded-lg text-white/80 transition hover:bg-white/[.08] hover:text-gold disabled:opacity-35"
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          title="Ricarica"
          aria-label="Ricarica stream"
          className="grid h-8 w-8 place-items-center rounded-lg text-white/80 transition hover:bg-white/[.08] hover:text-gold"
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onRemove(pane.id)}
          title="Chiudi pannello"
          aria-label="Chiudi pannello"
          className="grid h-8 w-8 place-items-center rounded-lg text-white/70 transition hover:bg-red-400/15 hover:text-red-300"
        >
          <X className="h-4 w-4" />
        </button>
      </footer>
    </section>
  );
}

export function MultiView() {
  const [panes, setPanes] = useState<MultiPane[]>([]);
  const [url, setUrl] = useState("");
  const [adding, setAdding] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const aliveRef = useRef(true);
  const toast = useApp((s) => s.toast);

  useEffect(() => {
    aliveRef.current = true;
    inputRef.current?.focus();
    api.surfaceOrder(true).catch((e) => {
      if (aliveRef.current) toast("error", `Livello video non disponibile: ${errText(e)}`);
    });
    return () => {
      aliveRef.current = false;
      void api.surfaceOrder(false).catch(() => {});
    };
  }, [toast]);

  const addPane = useCallback(async () => {
    if (adding) return;
    if (panes.length >= MAX_PANES) {
      setHint("Hai già 4 flussi aperti: chiudi un pannello per aggiungerne un altro.");
      return;
    }
    const raw = url.trim();
    if (!raw) {
      setHint("Incolla il link di uno stream o di una pagina video.");
      return;
    }
    setAdding(true);
    setHint(null);
    try {
      const res = await api.resolveStream(raw);
      if (!aliveRef.current) return;
      const pane: MultiPane = {
        id: `pane-${++seqRef.current}`,
        url: res.url,
        title: res.title?.trim() || titleFromUrl(raw),
        headers: res.headers,
        userAgent: res.userAgent,
      };
      setPanes((prev) => (prev.length >= MAX_PANES ? prev : [...prev, pane]));
      setUrl("");
    } catch (e) {
      if (aliveRef.current) setHint(errText(e));
    } finally {
      if (aliveRef.current) setAdding(false);
    }
  }, [adding, panes.length, url]);

  const removePane = useCallback((id: string) => {
    setPanes((prev) => prev.filter((p) => p.id !== id));
    setHint(null);
  }, []);

  const gridClass =
    panes.length <= 1 ? "grid-cols-1" : panes.length === 2 ? "grid-cols-2" : "grid-cols-2 grid-rows-2";

  return (
    <div className="flex h-full min-h-0 flex-col px-7 pb-6 pt-5">
      <div className="rounded-2xl border border-white/[.07] bg-gradient-to-br from-white/[.055] to-white/[.02] p-3 shadow-[0_10px_32px_rgba(0,0,0,0.22)]">
        <div className="flex items-center gap-2.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-gold/20 bg-gold/[.08] text-gold">
            <Link2 className="h-4 w-4" />
          </span>
          <input
            ref={inputRef}
            id="rommat-multistream-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void addPane();
              }
            }}
            placeholder="Incolla un link diretto (m3u8, mpd, mp4) o una pagina video supportata…"
            spellCheck={false}
            autoComplete="off"
            className="h-10 min-w-0 flex-1 rounded-xl border border-white/[.08] bg-black/25 px-3.5 text-[13px] text-white placeholder:text-mute/60 transition focus:border-gold/40 focus:bg-white/[.05] focus:shadow-[0_0_0_3px_rgba(246,193,119,0.08)]"
          />
          <span className="shrink-0 rounded-lg border border-white/[.07] bg-white/[.04] px-2.5 py-1.5 text-[11px] font-medium tabular-nums text-mute">
            {panes.length}/{MAX_PANES}
          </span>
          <button
            type="button"
            onClick={() => void addPane()}
            disabled={adding || panes.length >= MAX_PANES}
            className="btn-gold inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-4 text-[12.5px] font-semibold disabled:cursor-not-allowed disabled:opacity-45"
          >
            {adding ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {adding ? "Risolvo…" : "Aggiungi"}
          </button>
        </div>
        <div className="mt-2 flex min-h-[18px] items-center px-1 text-[11.5px]">
          {hint ? (
            <span className="flex items-center gap-1.5 text-red-300/90">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {hint}
            </span>
          ) : (
            <span className="text-mute/65">
              Ogni pannello ha i suoi comandi: riproduci, silenzia, ricarica o chiudi. Incolla un link diretto o l'indirizzo di una pagina web con un video: l'app cerca da sola il flusso da riprodurre.
            </span>
          )}
        </div>
      </div>

      {panes.length === 0 ? (
        <div className="mt-4 flex min-h-0 flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-white/[.09] bg-white/[.015]">
          <span className="grid h-14 w-14 place-items-center rounded-2xl border border-gold/20 bg-gold/[.07] text-gold">
            <CircleStop className="h-6 w-6" />
          </span>
          <h2 className="mt-4 text-[15px] font-semibold tracking-tight text-white">Nessun flusso aperto</h2>
          <p className="mt-1.5 max-w-[430px] text-center text-[12.5px] leading-relaxed text-mute">
            Incolla qui sopra un link e premi Invio: puoi affiancare fino a quattro stream e gestirli ognuno in autonomia.
          </p>
        </div>
      ) : (
        <div className={cx("mt-4 grid min-h-0 flex-1 gap-3", gridClass)}>
          {panes.map((pane, index) => (
            <StreamPane
              key={pane.id}
              pane={pane}
              wide={panes.length === 3 && index === 2}
              onRemove={removePane}
            />
          ))}
        </div>
      )}
    </div>
  );
}
