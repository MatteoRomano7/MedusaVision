import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Clock, Download, Loader2, MonitorPlay, Play, SearchX } from "lucide-react";
import { PosterCard } from "../components/Cards";
import { FavButton } from "../components/FavButton";
import { Art } from "../components/Art";
import { VirtualGrid } from "../components/VirtualGrid";
import { CatRail, CAT_COLORS, type CatEntry } from "../components/CatRail";
import { EmptyState, GroupChips, groupList, matches } from "../components/Bits";
import { useApp } from "../lib/store";
import { cx, fmtPosition, normalizeDuration } from "../lib/format";
import type { Episode } from "../lib/types";

export function SeriesView() {
  const loading = useApp((s) => s.seriesLoading);
  const detail = useApp((s) => s.seriesDetail);
  if (loading) return <SeriesLoading />;
  if (detail) return <SeriesDetailView />;
  return <SeriesGrid />;
}

function SeriesLoading() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 text-mute">
      <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/10 border-t-gold" />
      <span className="text-[13px]">Carico stagioni ed episodi…</span>
    </div>
  );
}

function SeriesGrid() {
  const playlist = useApp((s) => s.playlist);
  const query = useApp((s) => s.query);
  const [group, setGroup] = useState<string | null>(null);

  const series = useMemo(() => playlist?.series ?? [], [playlist]);
  const groups = useMemo(() => groupList(series), [series]);

  useEffect(() => {
    if (group && !groups.includes(group)) setGroup(null);
  }, [groups, group]);

  const railCats = useMemo<CatEntry[]>(() => {
    const counts = new Map<string, number>();
    for (const s of series) {
      const g = s.group || "Senza categoria";
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return [
      { key: "", label: "Tutte le serie", count: series.length, color: CAT_COLORS[0] },
      ...groups.map((g, i) => ({ key: g, label: g, count: counts.get(g) ?? 0, color: CAT_COLORS[(i + 1) % CAT_COLORS.length] })),
    ];
  }, [series, groups]);

  const filtered = useMemo(
    () => series.filter((s) => (!group || (s.group || "Senza categoria") === group) && matches(s, query)),
    [series, group, query],
  );

  if (!playlist || series.length === 0) {
    return (
      <EmptyState
        icon={MonitorPlay}
        title="Nessuna serie TV"
        text={
          playlist?.kind === "xtream"
            ? "Il portale non restituisce serie per questo profilo. Controlla l'abbonamento o prova un altro profilo."
            : "Le serie TV con stagioni ed episodi sono disponibili con i profili Xtream Codes. Con M3U puoi guardare canali live e film."
        }
      />
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <CatRail
        eyebrow="CATALOGO"
        title="Serie TV"
        subtitle="Scegli una categoria per filtrare le serie."
        cats={railCats}
        active={group ?? ""}
        onChange={(k) => setGroup(k || null)}
        noteTitle={`${series.length} serie`}
        noteText="Apri una serie per vedere stagioni ed episodi."
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="md:hidden">
          <GroupChips groups={groups} active={group} onChange={setGroup} total={series.length} />
        </div>
        {filtered.length === 0 ? (
          <EmptyState icon={SearchX} title="Nessuna serie trovata" text={`Nessun risultato per “${query}”${group ? ` in ${group}` : ""}. Cambia ricerca o categoria.`} />
        ) : (
          <VirtualGrid
            items={filtered}
            minColWidth={120}
            aspect={1.5}
            infoHeight={58}
            gap={12}
            padX={16}
            resetKey={`${group ?? ""}|${query}`}
            itemKey={(s) => s.id}
            renderItem={(s, colW) => <PosterCard item={s} kind="series" colWidth={colW} />}
          />
        )}
      </div>
    </div>
  );
}

function SeriesDetailView() {
  const detail = useApp((s) => s.seriesDetail)!;
  const profileId = useApp((s) => s.activeProfileId);
  const closeSeries = useApp((s) => s.closeSeries);
  const openPlayer = useApp((s) => s.openPlayer);
  const toast = useApp((s) => s.toast);
  const isFav = useApp((s) => s.favorites.series.includes(detail.seriesId));
  const toggleFavorite = useApp((s) => s.toggleFavorite);
  const resume = useApp((s) => s.resume);
  const downloads = useApp((s) => s.downloads);
  const startDownload = useApp((s) => s.startDownload);

  const seasons = useMemo(
    () => [...detail.seasons].sort((a, b) => a.season - b.season),
    [detail.seasons],
  );
  const [seasonNum, setSeasonNum] = useState<number | null>(seasons[0]?.season ?? null);

  useEffect(() => {
    if (seasonNum == null || !seasons.some((s) => s.season === seasonNum)) {
      setSeasonNum(seasons[0]?.season ?? null);
    }
  }, [seasons, seasonNum]);

  const season = seasons.find((s) => s.season === seasonNum) ?? seasons[0];
  const episodes = useMemo(
    () => [...(season?.episodes ?? [])].sort((a, b) => a.episode - b.episode),
    [season],
  );
  useEffect(() => {
    document.getElementById("series-scroll")?.scrollTo({ top: 0 });
  }, [seasonNum]);

  const totalEpisodes = seasons.reduce((n, s) => n + s.episodes.length, 0);

  const play = (ep: Episode) => {
    if (!ep.url) {
      toast("info", "Stream non disponibile per questo episodio.");
      return;
    }
    const seasonNumber = season?.season ?? ep.season;
    openPlayer({
      id: `${detail.seriesId}-s${seasonNumber}-e${ep.episode}`,
      name: detail.name,
      group: "Serie TV",
      logo: detail.logo,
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
  };

  return (
    <div id="series-scroll" className="no-scrollbar h-full overflow-y-auto" key={profileId ?? ""}>
      <div className="mx-auto max-w-[1180px] px-7 pb-12 pt-6">
        <button
          type="button"
          onClick={closeSeries}
          className="group inline-flex items-center gap-2 rounded-xl border border-white/[.07] bg-white/[.03] px-3 py-1.5 text-[12.5px] font-medium text-mute transition hover:border-gold/25 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4 transition group-hover:-translate-x-0.5" /> Tutte le serie
        </button>

        <div className="mt-5 flex flex-col gap-6 md:flex-row">
          <div className="relative aspect-[2/3] w-[168px] shrink-0 self-start overflow-hidden rounded-2xl border border-white/[.07] bg-panel shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)]">
            <Art src={detail.logo} name={detail.name} seed={detail.seriesId} fit="cover" textClass="text-[30px]" />
            <FavButton
              active={isFav}
              floating={false}
              alwaysVisible
              size="md"
              onToggle={() => void toggleFavorite("series", detail.seriesId)}
              className="absolute right-2.5 top-2.5 z-10"
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold/80">Serie TV</div>
            <h2 className="mt-1.5 text-[28px] font-bold leading-tight tracking-tight text-white">{detail.name}</h2>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-mute">
              <span className="rounded-full border border-white/[.08] bg-white/[.04] px-2.5 py-1">
                {seasons.length} {seasons.length === 1 ? "stagione" : "stagioni"}
              </span>
              <span className="rounded-full border border-white/[.08] bg-white/[.04] px-2.5 py-1">
                {totalEpisodes} episodi
              </span>
            </div>
            {detail.plot ? (
              <p className="mt-4 max-w-[760px] text-[13.5px] leading-relaxed text-white/70">{detail.plot}</p>
            ) : (
              <p className="mt-4 text-[13px] italic text-mute/60">Nessuna trama disponibile per questa serie.</p>
            )}
          </div>
        </div>

        {/* Stagioni */}
        {seasons.length > 0 && (
          <div className="mt-8">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-mute/70">Stagione</span>
              {seasons.map((s) => {
                const active = s.season === (season?.season ?? -1);
                return (
                  <button
                    key={s.season}
                    type="button"
                    onClick={() => setSeasonNum(s.season)}
                    className={cx(
                      "rounded-xl border px-3.5 py-1.5 text-[12.5px] font-semibold transition",
                      active
                        ? "border-gold/45 bg-gold/[.14] text-gold2"
                        : "border-white/[.08] bg-white/[.03] text-mute hover:border-white/15 hover:text-white",
                    )}
                  >
                    {s.season > 0 ? s.season : "Speciale"}
                    <span className={cx("ml-1.5 text-[10.5px] font-normal", active ? "text-gold/70" : "text-mute/55")}>
                      {s.episodes.length} ep.
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Episodi */}
            <div className="mt-3 flex flex-col gap-2">
              {episodes.length === 0 ? (
                <div className="rounded-2xl border border-white/[.06] bg-panel/50 px-5 py-8 text-center text-[13px] text-mute">
                  Nessun episodio disponibile per questa stagione.
                </div>
              ) : (
                episodes.map((ep, index) => {
                  const playId = `${detail.seriesId}-s${season?.season ?? ep.season}-e${ep.episode}`;
                  const saved = resume.find((r) => r.id === playId);
                  const pct = saved && saved.duration > 0 ? Math.min(100, Math.max(0, (saved.position / saved.duration) * 100)) : 0;
                  const dl = downloads.find((d) => d.id === playId);
                  const seasonNumber = season?.season ?? ep.season;
                  return (
                  <div
                    key={ep.id}
                    className="group relative flex w-full items-center gap-2 overflow-hidden rounded-2xl border border-white/[.06] bg-panel/50 pr-4 transition-all duration-200 hover:border-gold/30 hover:bg-panel2/90"
                  >
                    <button
                      type="button"
                      data-dpad-autofocus={index === 0 ? "" : undefined}
                      onClick={() => play(ep)}
                      className="flex min-w-0 flex-1 items-center gap-4 px-4 py-3.5 text-left"
                    >
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-white/[.07] bg-gradient-to-br from-white/[.07] to-transparent text-[15px] font-bold tabular-nums text-gold2 transition group-hover:border-gold/35 group-hover:from-gold/[.16]">
                      {ep.episode}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-white transition group-hover:text-gold2">
                        {ep.title || `Episodio ${ep.episode}`}
                      </span>
                      {ep.plot && (
                        <span className="mt-0.5 line-clamp-1 block text-[12px] text-mute">{ep.plot}</span>
                      )}
                      {saved && (
                        <span className="mt-1 block text-[11px] font-medium text-gold2">
                          Riprendi da {fmtPosition(saved.position)}
                        </span>
                      )}
                    </span>
                    {normalizeDuration(ep.duration) && (
                      <span className="hidden shrink-0 items-center gap-1.5 text-[11.5px] text-mute/70 sm:flex">
                        <Clock className="h-3.5 w-3.5" /> {normalizeDuration(ep.duration)}
                      </span>
                    )}
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[.05] text-white/80 transition group-hover:border-gold/50 group-hover:bg-gold group-hover:text-ink">
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    </span>
                    </button>
                    <button
                      type="button"
                      title={
                        dl?.status === "downloading"
                          ? "Download in corso"
                          : dl?.status === "done"
                            ? "Disponibile offline"
                            : "Scarica per la visione offline"
                      }
                      disabled={dl?.status === "downloading" || dl?.status === "done"}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        void startDownload({
                          id: playId,
                          kind: "episode",
                          name: detail.name,
                          logo: detail.logo ?? null,
                          subtitle: `Stagione ${seasonNumber} · Episodio ${ep.episode}${ep.title ? ` — ${ep.title}` : ""}`,
                          seriesId: detail.seriesId,
                          season: seasonNumber,
                          episode: ep.episode,
                          episodeId: ep.id,
                        });
                      }}
                      className={cx(
                        "grid h-9 w-9 shrink-0 place-items-center rounded-xl border transition",
                        dl?.status === "done"
                          ? "border-emerald-400/35 bg-emerald-400/10 text-emerald-300"
                          : dl?.status === "downloading"
                            ? "border-gold/35 bg-gold/[.12] text-gold2"
                            : "border-white/[.08] bg-white/[.03] text-mute hover:border-gold/40 hover:text-gold2",
                      )}
                    >
                      {dl?.status === "downloading" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : dl?.status === "done" ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                    </button>
                    {saved && (
                      <span className="absolute inset-x-0 bottom-0 h-[3px] bg-white/[.06]">
                        <span className="block h-full bg-gold" style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
