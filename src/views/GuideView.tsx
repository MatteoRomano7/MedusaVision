import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CalendarClock, Play, SearchX } from "lucide-react";
import { Art } from "../components/Art";
import { EpgSchedule } from "../components/EpgSchedule";
import { EmptyState, GhostButton, matches, PrimaryButton } from "../components/Bits";
import { useApp } from "../lib/store";
import { cx, fmtClock, fmtRemaining, nowSec } from "../lib/format";

export function GuideView() {
  const playlist = useApp((s) => s.playlist);
  const query = useApp((s) => s.query);
  const playChannel = useApp((s) => s.playChannel);
  const syncProfile = useApp((s) => s.syncProfile);
  const syncing = useApp((s) => s.syncing);

  const live = useMemo(() => playlist?.live ?? [], [playlist]);
  const filtered = useMemo(
    () => live.filter((c) => Boolean(c.streamId || c.tvgId) && matches(c, query)),
    [live, query],
  );
  const withoutEpg = useMemo(() => live.filter((c) => !(c.streamId || c.tvgId)), [live]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = filtered.find((c) => c.id === selectedId) ?? filtered[0] ?? null;

  useEffect(() => {
    if (filtered.length > 0 && !filtered.some((c) => c.id === selectedId)) {
      setSelectedId(filtered[0].id);
    }
  }, [filtered, selectedId]);

  const listRef = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => 62,
    overscan: 6,
  });

  if (!playlist || live.length === 0) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="Nessun palinsesto disponibile"
        text="La guida EPG si costruisce dai canali della tua sorgente. Sincronizza la playlist oppure aggiungi un profilo con EPG."
        action={<PrimaryButton onClick={() => void syncProfile()} disabled={syncing}>{syncing ? "Sincronizzo…" : "Sincronizza ora"}</PrimaryButton>}
      />
    );
  }

  if (filtered.length === 0) {
    return (
      <EmptyState
        icon={withoutEpg.length === live.length && !query ? CalendarClock : SearchX}
        title={withoutEpg.length === live.length && !query ? "Canali senza ID EPG" : "Nessun canale trovato"}
        text={
          withoutEpg.length === live.length && !query
            ? "Nessun canale della playlist espone un ID EPG (tvg-id o stream Xtream). Controlla la playlist o il provider."
            : `Nessun canale con guida corrisponde a “${query}”. Prova con un altro nome.`
        }
      />
    );
  }

  return (
    <div className="flex h-full min-h-0">
      {/* Lista canali */}
      <div className="flex w-[292px] shrink-0 flex-col border-r border-white/[.06]">
        <div className="flex items-center justify-between px-4 pb-2 pt-3 text-[10.5px] font-semibold uppercase tracking-[0.18em] text-mute/65">
          <span>Canali con guida</span>
          <span className="tabular-nums text-mute/50">{filtered.length}</span>
        </div>
        <div ref={listRef} className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <div style={{ height: virt.getTotalSize(), position: "relative", width: "100%" }}>
            {virt.getVirtualItems().map((row) => {
              const ch = filtered[row.index];
              const active = ch.id === (selected?.id ?? "");
              return (
                <div
                  key={row.key}
                  className="absolute left-0 top-0 w-full px-1"
                  style={{ height: row.size, transform: `translateY(${row.start}px)` }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedId(ch.id)}
                    title={ch.name}
                    className={cx(
                      "flex h-[56px] w-full items-center gap-2.5 rounded-xl border px-2 text-left transition-all",
                      active
                        ? "border-gold/35 bg-gradient-to-r from-gold/[.14] to-transparent"
                        : "border-transparent hover:bg-white/[.04]",
                    )}
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-white/[.06] bg-black/30 p-1">
                      <Art src={ch.logo} name={ch.name} seed={ch.id} fit="contain" textClass="text-[11px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cx("block truncate text-[12.5px] font-semibold", active ? "text-gold2" : "text-white/90")}>
                        {ch.name}
                      </span>
                      <span className="block truncate text-[10.5px] uppercase tracking-wider text-mute/60">
                        {ch.group || "Senza categoria"}
                      </span>
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Dettaglio canale + palinsesto */}
      {selected && (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center gap-3.5 border-b border-white/[.05] px-6 py-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/[.07] bg-gradient-to-br from-white/[.05] to-transparent p-1.5">
              <Art src={selected.logo} name={selected.name} seed={selected.id} fit="contain" textClass="text-[12px]" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15.5px] font-semibold tracking-tight text-white">{selected.name}</div>
              <div className="mt-0.5 truncate text-[11.5px] uppercase tracking-wider text-mute/70">{selected.group || "Senza categoria"}</div>
            </div>
            <GhostButton onClick={() => playChannel(selected)} className="!inline-flex shrink-0 !items-center !gap-2 !px-4 !py-2">
              <Play className="h-4 w-4 fill-gold text-gold" /> Guarda ora
            </GhostButton>
          </div>
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pt-2">
            <EpgSchedule ch={selected} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Piccola riga "in onda ora" usata nel pannello laterale del player. */
export function NowOnAir({ ch }: { ch: Parameters<typeof EpgSchedule>[0]["ch"] }) {
  const epgNow = useApp((s) => s.epgNow[ch.id]);
  const now = nowSec();
  const cur = epgNow?.find((p) => p.start <= now && p.end > now);
  if (!cur) return null;
  return (
    <div className="rounded-2xl border border-gold/25 bg-gold/[.07] px-3.5 py-3">
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> In onda
      </div>
      <div className="mt-1 truncate text-[13px] font-semibold text-white">{cur.title}</div>
      <div className="mt-0.5 text-[11px] text-mute">
        {fmtClock(cur.start)} – {fmtClock(cur.end)} · {fmtRemaining(cur.end, now)}
      </div>
    </div>
  );
}
