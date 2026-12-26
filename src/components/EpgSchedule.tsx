import { useEffect, useState } from "react";
import { CalendarClock, RefreshCw } from "lucide-react";
import { useApp } from "../lib/store";
import { cx, fmtClock, formatDayLabel, nowSec, programProgress } from "../lib/format";
import type { Channel, EpgProgram } from "../lib/types";

function useTick(ms = 30_000) {
  const [now, setNow] = useState(() => nowSec());
  useEffect(() => {
    const t = window.setInterval(() => setNow(nowSec()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * Palinsesto del giorno per un canale, con programma in onda evidenziato.
 * Usato nella Guida EPG, nel pannello laterale del player e nel drawer del canale.
 */
export function EpgSchedule({ ch, dense = false }: { ch: Channel; dense?: boolean }) {
  const epgDay = useApp((s) => s.epgDay[ch.id]);
  const status = useApp((s) => s.epgDayStatus[ch.id]);
  const error = useApp((s) => s.epgDayError[ch.id]);
  const epgNow = useApp((s) => s.epgNow[ch.id]);
  const loadEpgDay = useApp((s) => s.loadEpgDay);
  const loadEpgNow = useApp((s) => s.loadEpgNow);
  const retryEpgDay = useApp((s) => s.retryEpgDay);
  const playlist = useApp((s) => s.playlist);
  const profile = useApp((s) => s.profiles.find((p) => p.id === s.activeProfileId) ?? null);
  const now = useTick();

  useEffect(() => {
    void loadEpgDay(ch);
  }, [ch, loadEpgDay]);

  const list: EpgProgram[] | undefined =
    epgDay && epgDay.length > 0 ? epgDay : epgNow && epgNow.length > 0 ? epgNow : epgDay ?? epgNow;

  if (status === "loading" && !list) {
    return (
      <div className={cx("flex flex-col gap-2", dense ? "p-4" : "p-7")}>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex animate-pulse gap-3 rounded-2xl border border-white/[.04] bg-white/[.02] p-3.5">
            <div className="h-9 w-14 shrink-0 rounded-lg bg-white/[.06]" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-1/2 rounded bg-white/[.07]" />
              <div className="h-3 w-5/6 rounded bg-white/[.04]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (status === "error" && !list) {
    return (
      <div className={cx("flex flex-col items-start gap-3", dense ? "p-4" : "p-7")}>
        <div className="rounded-2xl border border-red-400/20 bg-red-400/[.06] px-4 py-3 text-[12.5px] leading-relaxed text-red-200/90">
          <div className="mb-1 font-semibold text-red-200">Guida non disponibile per questo canale</div>
          {error || "Il provider non ha risposto con un palinsesto valido."}
        </div>
        <button
          type="button"
          onClick={() => retryEpgDay(ch)}
          className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.04] px-3.5 py-2 text-[12px] font-medium text-white/85 transition hover:border-gold/30 hover:text-gold"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Riprova
        </button>
      </div>
    );
  }

  if (!list || list.length === 0) {
    const isM3u = playlist?.kind === "m3u";
    const noEpg = isM3u && !playlist?.epgUrl && !ch.tvgId;
    const noTvg = isM3u && !ch.tvgId;
    const text = noEpg
      ? "Nessuna guida EPG configurata per questo profilo: aggiungi il link XMLTV nelle impostazioni del profilo."
      : noTvg
        ? "Questo canale non ha un ID EPG (tvg-id) nella playlist, quindi non può essere abbinato al palinsesto XMLTV."
        : playlist?.kind === "m3u" && !playlist?.epgUrl
          ? "Il canale ha un tvg-id ma il profilo non ha un link XMLTV configurato. Puoi aggiungerlo modificando il profilo."
          : "Nessun programma in palinsesto per questo canale.";
    return (
      <div className={cx("flex items-start gap-3 text-[12.5px] leading-relaxed text-mute", dense ? "p-4" : "p-7")}>
        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-gold/80" />
        <span>{text}</span>
      </div>
    );
  }

  const firstFutureIdx = list.findIndex((p) => p.start > now);
  let lastDay = "";

  return (
    <div className={cx("flex flex-col gap-2", dense ? "p-3" : "px-7 pb-8 pt-2")}>
      {list.map((p, i) => {
        const live = p.start <= now && p.end > now;
        const future = p.start > now;
        const ended = p.end <= now;
        const dayLabel = formatDayLabel(p.start);
        const showDay = dayLabel !== lastDay;
        lastDay = dayLabel;
        const isNext = i === firstFutureIdx;
        return (
          <div key={`${p.start}-${i}`}>
            {showDay && (
              <div className={cx("mb-2 mt-3 flex items-center gap-3 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-mute/60", i === 0 && "mt-0")}>
                {dayLabel}
                <span className="h-px flex-1 bg-white/[.06]" />
              </div>
            )}
            <div
              className={cx(
                "relative overflow-hidden rounded-2xl border transition-colors",
                dense ? "px-3 py-2.5" : "px-4 py-3.5",
                live
                  ? "border-gold/40 bg-gradient-to-r from-gold/[.14] to-transparent shadow-[0_0_0_3px_rgba(246,193,119,0.05)]"
                  : isNext
                    ? "border-white/[.1] bg-white/[.035]"
                    : "border-white/[.05] bg-white/[.015]",
                ended && "opacity-45",
              )}
            >
              <div className="flex items-start gap-3">
                <div className={cx("shrink-0 tabular-nums", dense ? "w-[42px]" : "w-[52px]")}>
                  <div className={cx("font-semibold", dense ? "text-[12px]" : "text-[13px]", live ? "text-gold2" : "text-white/85")}>
                    {fmtClock(p.start)}
                  </div>
                  <div className="text-[10.5px] text-mute/60">{fmtClock(p.end)}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className={cx("font-semibold leading-snug tracking-tight", dense ? "text-[12.5px]" : "text-[13.5px]", live ? "text-white" : "text-white/90")}>
                      {p.title}
                    </div>
                    {live && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> In onda
                      </span>
                    )}
                    {isNext && (
                      <span className="rounded-full bg-white/[.07] px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-mute">
                        A seguire
                      </span>
                    )}
                  </div>
                  {p.description && (
                    <p className={cx("mt-1 leading-relaxed text-mute", dense ? "line-clamp-2 text-[11.5px]" : "line-clamp-3 text-[12px]")}>
                      {p.description}
                    </p>
                  )}
                </div>
              </div>
              {live && (
                <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-white/[.07]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-gold2 to-gold"
                    style={{ width: `${programProgress(p, now)}%` }}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
