import { useMemo, useState } from "react";
import { Clapperboard, MonitorPlay, SearchX, Star, Tv } from "lucide-react";
import { ChannelCard, PosterCard } from "../components/Cards";
import { EmptyState, matches } from "../components/Bits";
import { useApp } from "../lib/store";
import { cx } from "../lib/format";
import type { Channel, FavKind, VodItem } from "../lib/types";

const TABS: Array<{ key: FavKind; label: string; icon: typeof Tv }> = [
  { key: "channels", label: "Canali", icon: Tv },
  { key: "movies", label: "Film", icon: Clapperboard },
  { key: "series", label: "Serie", icon: MonitorPlay },
];

export function FavoritesView() {
  const playlist = useApp((s) => s.playlist);
  const favorites = useApp((s) => s.favorites);
  const query = useApp((s) => s.query);
  const [tab, setTab] = useState<FavKind>(() => {
    const f = useApp.getState().favorites;
    if (f.channels.length) return "channels";
    if (f.movies.length) return "movies";
    return f.series.length ? "series" : "channels";
  });

  const counts: Record<FavKind, number> = {
    channels: favorites.channels.length,
    movies: favorites.movies.length,
    series: favorites.series.length,
  };
  const total = counts.channels + counts.movies + counts.series;

  const items = useMemo(() => {
    if (!playlist) return [];
    const ids = new Set<string>(favorites[tab]);
    if (tab === "channels") return playlist.live.filter((c) => ids.has(c.id) && matches(c, query));
    if (tab === "movies") return playlist.movies.filter((m) => ids.has(m.id) && matches(m, query));
    return playlist.series.filter((s) => ids.has(s.id) && matches(s, query));
  }, [playlist, favorites, tab, query]);

  if (total === 0) {
    return (
      <EmptyState
        icon={Star}
        title="Ancora nessun preferito"
        text="Tocca la stella su un canale, un film o una serie per ritrovarlo qui. I preferiti sono salvati per ogni profilo."
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 px-7 py-3">
        {TABS.map(({ key, label, icon: Icon }) => {
          const active = tab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={cx(
                "flex items-center gap-2 rounded-xl border px-4 py-2 text-[12.5px] font-semibold transition",
                active
                  ? "border-gold/45 bg-gold/[.14] text-gold2 shadow-[0_0_0_3px_rgba(255,255,255,0.06)]"
                  : "border-white/[.07] bg-white/[.03] text-mute hover:border-white/15 hover:text-white",
              )}
            >
              <Icon className={cx("h-4 w-4", active ? "text-gold" : "")} />
              {label}
              <span className={cx("rounded-md px-1.5 py-0.5 text-[10.5px] tabular-nums", active ? "bg-gold/15 text-gold" : "bg-white/[.06] text-mute/70")}>
                {counts[key]}
              </span>
            </button>
          );
        })}
      </div>

      {counts[tab] === 0 ? (
        <EmptyState
          icon={Star}
          title={`Nessun preferito in “${TABS.find((t) => t.key === tab)?.label}”`}
          text="Scegli un'altra scheda oppure aggiungi elementi con la stella dalle sezioni Live, Film e Serie TV."
        />
      ) : items.length === 0 ? (
        <EmptyState icon={SearchX} title="Nessun risultato" text={`Nessun preferito corrisponde a “${query}”. Modifica la ricerca o svuotala.`} />
      ) : (
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-7 pb-10 pt-2">
          {tab === "channels" ? (
            <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(228px, 1fr))" }}>
              {(items as Channel[]).map((ch) => (
                <ChannelCard key={ch.id} ch={ch} />
              ))}
            </div>
          ) : (
            <div className="grid gap-x-4 gap-y-6" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(154px, 1fr))" }}>
              {(items as VodItem[]).map((it) => (
                <div key={it.id} className="min-w-0">
                  <PosterCard item={it} kind={tab === "movies" ? "movie" : "series"} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
