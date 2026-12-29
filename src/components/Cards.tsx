import { useEffect, useState } from "react";
import { CalendarClock, Download, Play, Star, MonitorPlay } from "lucide-react";
import { Art } from "./Art";
import { FavButton } from "./FavButton";
import { useApp } from "../lib/store";
import { cx, currentProgram, nextProgram, nowSec } from "../lib/format";
import type { Channel, VodItem } from "../lib/types";

function useNow() {
  const [now, setNow] = useState(() => nowSec());
  useEffect(() => {
    const t = window.setInterval(() => setNow(nowSec()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/* ------------------------------- Canale Live ------------------------------- */

export function ChannelCard({ ch, colWidth }: { ch: Channel; colWidth?: number }) {
  const epgNow = useApp((s) => s.epgNow[ch.id]);
  const epgErr = useApp((s) => s.epgNowError[ch.id]);
  const loading = useApp((s) => Boolean(s.epgNowLoading[ch.id]));
  const loadEpgNow = useApp((s) => s.loadEpgNow);
  const playChannel = useApp((s) => s.playChannel);
  const openGuide = useApp((s) => s.openGuide);
  const isFav = useApp((s) => s.favorites.channels.includes(ch.id));
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const now = useNow();

  useEffect(() => {
    void loadEpgNow(ch);
  }, [ch, loadEpgNow]);

  const cur = currentProgram(epgNow, now);
  const next = nextProgram(epgNow, now);

  return (
    <div className="group relative h-full overflow-hidden rounded-2xl border border-white/[.06] bg-panel/60 transition-all duration-200 hover:-translate-y-0.5 hover:border-gold/25 hover:bg-panel2/90 hover:shadow-[0_14px_36px_-14px_rgba(0,0,0,0.7)]">
      <button
        type="button"
        onClick={() => playChannel(ch)}
        title={`Guarda ${ch.name}`}
        className="flex h-full w-full flex-col text-left"
      >
        <div
          className={cx("relative w-full shrink-0 overflow-hidden bg-gradient-to-br from-white/[.035] to-transparent", colWidth == null && "aspect-video")}
          style={colWidth != null ? { height: Math.round(colWidth * 0.5625) } : undefined}
        >
          <div className="absolute inset-0 flex items-center justify-center p-3.5">
            <Art src={ch.logo} name={ch.name} seed={ch.id} fit="contain" textClass="text-[19px]" />
          </div>
          {ch.group && (
            <span className="absolute left-2.5 top-2.5 max-w-[62%] truncate rounded-full border border-white/[.07] bg-black/55 px-2 py-0.5 text-[9.5px] font-medium uppercase tracking-wider text-white/70 backdrop-blur">
              {ch.group}
            </span>
          )}
          <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="grid h-11 w-11 scale-90 place-items-center rounded-full bg-gold text-ink shadow-[0_8px_24px_rgba(255,255,255,0.45)] transition-transform duration-200 group-hover:scale-100">
              <Play className="ml-0.5 h-5 w-5 fill-ink" />
            </span>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-1 px-3.5 pb-3 pt-2.5">
          <div className="truncate text-[13.5px] font-semibold tracking-tight text-white group-hover:text-gold2">{ch.name}</div>
          {cur ? (
            <>
              <div className="truncate text-[11.5px] text-white/75">
                <span className="mr-1 inline-block h-1.5 w-1.5 -translate-y-px rounded-full bg-emerald-400 align-middle shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
                {cur.title}
              </div>
              {next ? (
                <div className="truncate text-[11px] text-mute/75">Poi: {next.title}</div>
              ) : (
                <div className="truncate text-[11px] text-mute/40">—</div>
              )}
            </>
          ) : loading ? (
            <div className="mt-0.5 h-3 w-2/3 animate-pulse rounded bg-white/[.07]" />
          ) : epgErr ? (
            <div className="truncate text-[11px] text-mute/50" title={epgErr}>Guida non disponibile</div>
          ) : (
            <div className="truncate text-[11px] text-mute/45">Nessun programma in onda</div>
          )}
        </div>
      </button>

      <FavButton
        active={isFav}
        onToggle={() => void toggleFavorite("channels", ch.id)}
        className="absolute right-2 top-2 z-10"
      />
      <button
        type="button"
        title="Guida EPG del canale"
        aria-label="Guida EPG del canale"
        onClick={(e) => {
          e.stopPropagation();
          openGuide(ch);
        }}
        className="absolute right-11 top-2 z-10 grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-black/55 text-white/85 opacity-0 backdrop-blur transition hover:bg-black/80 hover:text-gold group-hover:opacity-100 focus-visible:opacity-100"
      >
        <CalendarClock className="h-4 w-4" />
      </button>
    </div>
  );
}

/* --------------------------- Locandina Film / Serie -------------------------- */

export function PosterCard({
  item,
  kind,
  colWidth,
  onDownload,
}: {
  item: VodItem;
  kind: "movie" | "series";
  colWidth?: number;
  onDownload?: () => void;
}) {
  const playMovie = useApp((s) => s.playMovie);
  const openSeries = useApp((s) => s.openSeries);
  const isFav = useApp((s) => (kind === "movie" ? s.favorites.movies : s.favorites.series).includes(item.id));
  const toggleFavorite = useApp((s) => s.toggleFavorite);

  const meta = [item.year, item.group && kind === "series" ? item.group : null].filter(Boolean).join(" · ");

  return (
    <div className="group relative h-full">
      <button
        type="button"
        onClick={() => (kind === "movie" ? playMovie(item) : void openSeries(item))}
        title={kind === "movie" ? `Guarda ${item.name}` : `Apri ${item.name}`}
        className="flex h-full w-full flex-col text-left"
      >
        <div
          className={cx(
            "relative w-full shrink-0 overflow-hidden rounded-2xl border border-white/[.06] bg-panel shadow-[0_10px_28px_-16px_rgba(0,0,0,0.8)] transition-all duration-300 group-hover:-translate-y-0.5 group-hover:border-gold/25 group-hover:shadow-[0_16px_36px_-14px_rgba(0,0,0,0.85)]",
            colWidth == null && "aspect-[2/3]",
          )}
          style={colWidth != null ? { height: Math.round(colWidth * 1.5) } : undefined}
        >
          <div className="poster-shine absolute inset-0 transition-transform duration-500 group-hover:scale-[1.05]">
            <Art src={item.logo} name={item.name} seed={item.id} fit="cover" textClass="text-[26px]" />
          </div>
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
          {item.rating && Number(item.rating) > 0 && (
            <span className="absolute bottom-2.5 left-2.5 flex items-center gap-1 rounded-full border border-white/10 bg-black/60 px-2 py-0.5 text-[10.5px] font-semibold text-gold2 backdrop-blur">
              <Star className="h-3 w-3 fill-gold text-gold" /> {item.rating}
            </span>
          )}
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="grid h-11 w-11 scale-90 place-items-center rounded-full bg-gold text-ink shadow-[0_8px_24px_rgba(255,255,255,0.45)] transition-transform duration-200 group-hover:scale-100">
              {kind === "movie" ? <Play className="ml-0.5 h-5 w-5 fill-ink" /> : <MonitorPlay className="h-5 w-5" />}
            </span>
          </div>
        </div>

        <div className="min-h-0 flex-1 px-0.5 pt-2">
          <div className={cx("text-[13px] font-semibold leading-snug tracking-tight text-white transition group-hover:text-gold2", "line-clamp-2")}>
            {item.name}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-mute/80">
            {meta || (kind === "movie" ? "Film" : "Serie TV")}
          </div>
        </div>
      </button>

      <FavButton
        active={isFav}
        onToggle={() => void toggleFavorite(kind === "movie" ? "movies" : "series", item.id)}
        className="absolute right-2 top-2 z-10"
      />
      {onDownload && (
        <button
          type="button"
          onClick={(ev) => {
            ev.stopPropagation();
            onDownload();
          }}
          title={kind === "movie" ? `Scarica ${item.name}` : "Scarica"}
          className="absolute left-2 top-2 z-10 grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-black/55 text-white/85 opacity-0 backdrop-blur transition hover:bg-black/80 hover:text-gold focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Download className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
