import { useMemo } from "react";
import { CalendarClock, Clapperboard, History, MonitorPlay, Play, Sparkles, Star, Tv } from "lucide-react";
import { ChannelCard, PosterCard } from "../components/Cards";
import { EmptyState, GhostButton, PrimaryButton } from "../components/Bits";
import { Art } from "../components/Art";
import { useApp } from "../lib/store";
import { cx, fmtDate, fmtDuration } from "../lib/format";
import type { ReactNode } from "react";

function ScrollRow({
  title,
  icon: Icon,
  hint,
  onMore,
  children,
}: {
  title: string;
  icon: typeof Tv;
  hint?: string;
  onMore?: () => void;
  children: ReactNode;
}) {
  return (
    <section className="mt-7">
      <div className="flex items-end justify-between gap-4 px-7">
        <div className="flex items-baseline gap-2.5">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-white">
            <Icon className="h-4 w-4 text-gold" /> {title}
          </h2>
          {hint && <span className="text-[11.5px] text-mute/60">{hint}</span>}
        </div>
        {onMore && (
          <button
            type="button"
            onClick={onMore}
            className="rounded-lg px-2 py-1 text-[12px] font-medium text-mute transition hover:bg-white/[.06] hover:text-gold2"
          >
            Vedi tutti →
          </button>
        )}
      </div>
      <div
        className="no-scrollbar mt-3 flex gap-4 overflow-x-auto px-7 pb-2 pt-1"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {children}
      </div>
    </section>
  );
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 6) return "Buonanotte";
  if (h < 13) return "Buongiorno";
  if (h < 18) return "Buon pomeriggio";
  return "Buonasera";
}

export function HomeView() {
  const playlist = useApp((s) => s.playlist);
  const profile = useApp((s) => s.profiles.find((p) => p.id === s.activeProfileId) ?? null);
  const favorites = useApp((s) => s.favorites);
  const recents = useApp((s) => s.recents);
  const resume = useApp((s) => s.resume);
  const resumeOpening = useApp((s) => s.resumeOpening);
  const playResume = useApp((s) => s.playResume);
  const syncing = useApp((s) => s.syncing);
  const syncProfile = useApp((s) => s.syncProfile);
  const setView = useApp((s) => s.setView);

  const live = useMemo(() => playlist?.live ?? [], [playlist]);
  const movies = useMemo(() => playlist?.movies ?? [], [playlist]);
  const series = useMemo(() => playlist?.series ?? [], [playlist]);

  const byId = useMemo(() => new Map(live.map((c) => [c.id, c])), [live]);

  const recentChannels = useMemo(
    () => recents.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => Boolean(c)),
    [recents, byId],
  );

  const featuredChannels = useMemo(() => {
    const fav = new Set(favorites.channels);
    const first = live.filter((c) => fav.has(c.id));
    const firstIds = new Set(first.map((c) => c.id));
    const rest = live.filter((c) => !firstIds.has(c.id));
    return [...first, ...rest].slice(0, 16);
  }, [live, favorites.channels]);

  const featuredMovies = useMemo(() => {
    const fav = new Set(favorites.movies);
    const first = movies.filter((m) => fav.has(m.id));
    const ids = new Set(first.map((m) => m.id));
    return [...first, ...movies.filter((m) => !ids.has(m.id))].slice(0, 16);
  }, [movies, favorites.movies]);

  const featuredSeries = useMemo(() => {
    const fav = new Set(favorites.series);
    const first = series.filter((s) => fav.has(s.id));
    const ids = new Set(first.map((s) => s.id));
    return [...first, ...series.filter((s) => !ids.has(s.id))].slice(0, 16);
  }, [series, favorites.series]);

  if (!playlist) {
    if (syncing) {
      return (
        <div className="flex h-full flex-col items-center justify-center gap-4 text-mute">
          <span className="h-9 w-9 animate-spin rounded-full border-2 border-white/10 border-t-gold" />
          <span className="text-[13px]">Scarico canali, film e serie dal provider…</span>
        </div>
      );
    }
    return (
      <EmptyState
        icon={Tv}
        title="Nessuna playlist caricata"
        text="Sincronizza il profilo per scaricare canali, film e serie dalla tua sorgente. Se il problema continua, controlla i dati del profilo nelle impostazioni."
        action={
          <PrimaryButton onClick={() => void syncProfile()} disabled={syncing}>
            Sincronizza ora
          </PrimaryButton>
        }
      />
    );
  }

  const stats = [
    { label: "Canali Live", value: live.length, icon: Tv, view: "live" as const, tint: "from-violet/25" },
    { label: "Film", value: movies.length, icon: Clapperboard, view: "movies" as const, tint: "from-gold/20" },
    { label: "Serie TV", value: series.length, icon: MonitorPlay, view: "series" as const, tint: "from-emerald-400/15" },
  ];
  const favTotal = favorites.channels.length + favorites.movies.length + favorites.series.length;

  return (
    <div className="no-scrollbar h-full overflow-y-auto pb-10">
      {/* Hero */}
      <div className="px-7 pt-6">
        <div className="relative overflow-hidden rounded-3xl border border-white/[.07] bg-gradient-to-br from-violet/[.16] via-panel to-gold/[.06] p-7 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.9)]">
          <div className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full bg-gold/[.12] blur-3xl" />
          <div className="pointer-events-none absolute -bottom-32 left-1/3 h-64 w-64 rounded-full bg-violet/[.25] blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-6">
            <div className="min-w-0 max-w-[560px]">
              <div className="flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.22em] text-gold/85">
                <Sparkles className="h-3.5 w-3.5" />
                {greeting()}
                {profile ? ` · ${profile.name}` : ""}
              </div>
              <h2 className="mt-2 text-[27px] font-bold leading-tight tracking-tight text-white">
                Tutto il tuo intrattenimento, <span className="text-gradient-gold">in un unico posto.</span>
              </h2>
              <p className="mt-2 max-w-[480px] text-[13px] leading-relaxed text-mute">
                Canali live, film, serie ed EPG sempre a portata di mano. La riproduzione resta in questa finestra: premi
                un canale per iniziare.
              </p>
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <PrimaryButton onClick={() => setView("live")} className="!inline-flex !items-center !gap-2">
                  <Play className="h-4 w-4 fill-ink" /> Guarda la TV
                </PrimaryButton>
                <GhostButton onClick={() => setView("guide")} className="!inline-flex !items-center !gap-2">
                  <CalendarClock className="h-4 w-4 text-gold" /> Guida EPG
                </GhostButton>
                <GhostButton onClick={() => setView("favorites")} className="!inline-flex !items-center !gap-2">
                  <Star className="h-4 w-4 text-gold" /> Preferiti ({favTotal})
                </GhostButton>
              </div>
              <div className="mt-4 text-[11px] text-mute/60">
                Playlist aggiornata il {fmtDate(playlist.updatedAt)}
                {syncing ? " · sincronizzazione in corso…" : ""}
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              {stats.map((st) => {
                const Icon = st.icon;
                return (
                  <button
                    key={st.label}
                    type="button"
                    onClick={() => setView(st.view)}
                    className={cx(
                      "group min-w-[132px] rounded-2xl border border-white/[.08] bg-gradient-to-br to-white/[.02] p-4 text-left backdrop-blur transition hover:-translate-y-0.5 hover:border-gold/30",
                      st.tint,
                    )}
                  >
                    <Icon className="h-[18px] w-[18px] text-gold" />
                    <div className="mt-2.5 text-[24px] font-bold leading-none tabular-nums tracking-tight text-white">
                      {st.value.toLocaleString("it-IT")}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-mute">
                      {st.label}
                      <span className="opacity-0 transition group-hover:opacity-100">→</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {resume.length > 0 && (
        <ScrollRow title="Continua a guardare" icon={History} hint="riprendi da dove eri rimasto">
          {resume.map((entry) => {
            const pct = entry.duration > 0 ? Math.min(100, Math.max(0, (entry.position / entry.duration) * 100)) : 0;
            const left = fmtDuration(entry.duration - entry.position);
            const busy = resumeOpening === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                disabled={busy}
                onClick={() => void playResume(entry)}
                title={`Riprendi ${entry.name}`}
                className={cx(
                  "group w-[168px] shrink-0 text-left transition disabled:opacity-60",
                )}
              >
                <span className="relative block aspect-[2/3] w-full overflow-hidden rounded-2xl border border-white/[.06] bg-panel shadow-[0_10px_28px_-16px_rgba(0,0,0,0.8)] transition-all duration-300 group-hover:-translate-y-0.5 group-hover:border-gold/30 group-hover:shadow-[0_16px_36px_-14px_rgba(0,0,0,0.85)]">
                  <Art src={entry.logo} name={entry.name} seed={entry.id} fit="cover" textClass="text-[26px]" />
                  <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                  <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span className="grid h-11 w-11 place-items-center rounded-full bg-gold text-ink shadow-[0_8px_24px_rgba(255,255,255,0.45)]">
                      <Play className="ml-0.5 h-5 w-5 fill-ink" />
                    </span>
                  </span>
                  <span className="absolute inset-x-2.5 bottom-2.5 h-1 overflow-hidden rounded-full bg-white/25">
                    <span className="block h-full rounded-full bg-gold" style={{ width: `${pct}%` }} />
                  </span>
                </span>
                <span className="mt-2 line-clamp-1 block text-[13px] font-semibold tracking-tight text-white transition group-hover:text-gold2">
                  {entry.name}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-mute/80">
                  {busy ? "Apro l'episodio…" : `${entry.kind === "episode" && entry.subtitle ? `${entry.subtitle} · ` : ""}${left} rimasti`}
                </span>
              </button>
            );
          })}
        </ScrollRow>
      )}

      {recentChannels.length > 0 && (
        <ScrollRow title="Ultimi canali" icon={History} hint="ripresa rapida">
          {recentChannels.map((ch) => (
            <div key={ch.id} className="h-[259px] w-[296px] shrink-0">
              <ChannelCard ch={ch} colWidth={296} />
            </div>
          ))}
        </ScrollRow>
      )}

      {featuredChannels.length > 0 && (
        <ScrollRow
          title="Canali in evidenza"
          icon={Tv}
          hint={`${live.length.toLocaleString("it-IT")} live${favorites.channels.length ? " · preferiti in testa" : ""}`}
          onMore={() => setView("live")}
        >
          {featuredChannels.map((ch) => (
            <div key={ch.id} className="h-[259px] w-[296px] shrink-0">
              <ChannelCard ch={ch} colWidth={296} />
            </div>
          ))}
        </ScrollRow>
      )}

      {featuredMovies.length > 0 && (
        <ScrollRow
          title="Film dal catalogo"
          icon={Clapperboard}
          hint={`${movies.length} titoli`}
          onMore={() => setView("movies")}
        >
          {featuredMovies.map((m) => (
            <div key={m.id} className="h-[320px] w-[168px] shrink-0">
              <PosterCard item={m} kind="movie" colWidth={168} />
            </div>
          ))}
        </ScrollRow>
      )}

      {featuredSeries.length > 0 && (
        <ScrollRow
          title="Serie TV da maratona"
          icon={MonitorPlay}
          hint={`${series.length} serie`}
          onMore={() => setView("series")}
        >
          {featuredSeries.map((s) => (
            <div key={s.id} className="h-[320px] w-[168px] shrink-0">
              <PosterCard item={s} kind="series" colWidth={168} />
            </div>
          ))}
        </ScrollRow>
      )}

      {live.length === 0 && movies.length === 0 && series.length === 0 && (
        <div className="mt-6">
          <EmptyState
            icon={Tv}
            title="La playlist è vuota"
            text="La sorgente ha risposto ma non contiene canali, film o serie. Prova a sincronizzare di nuovo o controlla che l'abbonamento sia attivo."
            action={
              <PrimaryButton onClick={() => void syncProfile()} disabled={syncing}>
                {syncing ? "Sincronizzo…" : "Sincronizza ora"}
              </PrimaryButton>
            }
          />
        </div>
      )}
    </div>
  );
}
