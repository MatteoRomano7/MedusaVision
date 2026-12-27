import { useEffect, useMemo, useState } from "react";
import { Clapperboard, SearchX } from "lucide-react";
import { PosterCard } from "../components/Cards";
import { VirtualGrid } from "../components/VirtualGrid";
import { CatRail, CAT_COLORS, type CatEntry } from "../components/CatRail";
import { EmptyState, GroupChips, groupList, matches, PrimaryButton } from "../components/Bits";
import { useApp } from "../lib/store";

export function MoviesView() {
  const playlist = useApp((s) => s.playlist);
  const query = useApp((s) => s.query);
  const syncProfile = useApp((s) => s.syncProfile);
  const syncing = useApp((s) => s.syncing);
  const startDownload = useApp((s) => s.startDownload);
  const [group, setGroup] = useState<string | null>(null);

  const movies = useMemo(() => playlist?.movies ?? [], [playlist]);
  const groups = useMemo(() => groupList(movies), [movies]);

  useEffect(() => {
    if (group && !groups.includes(group)) setGroup(null);
  }, [groups, group]);

  const railCats = useMemo<CatEntry[]>(() => {
    const counts = new Map<string, number>();
    for (const m of movies) {
      const g = m.group || "Senza categoria";
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return [
      { key: "", label: "Tutti i film", count: movies.length, color: CAT_COLORS[0] },
      ...groups.map((g, i) => ({ key: g, label: g, count: counts.get(g) ?? 0, color: CAT_COLORS[(i + 1) % CAT_COLORS.length] })),
    ];
  }, [movies, groups]);

  const filtered = useMemo(
    () => movies.filter((m) => (!group || (m.group || "Senza categoria") === group) && matches(m, query)),
    [movies, group, query],
  );

  if (!playlist || movies.length === 0) {
    return (
      <EmptyState
        icon={Clapperboard}
        title="Nessun film nel catalogo"
        text={
          playlist?.kind === "xtream"
            ? "Il portale non restituisce film VOD per questo profilo. Puoi comunque guardare i canali live o le serie TV."
            : "Nella playlist M3U non sono stati riconosciuti film VOD. I film arrivano dalle playlist con filmati .mp4/.mkv o da un profilo Xtream Codes."
        }
        action={<PrimaryButton onClick={() => void syncProfile()} disabled={syncing}>{syncing ? "Sincronizzo…" : "Sincronizza ora"}</PrimaryButton>}
      />
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <CatRail
        eyebrow="CATALOGO"
        title="Film"
        subtitle="Scegli una categoria per filtrare il catalogo."
        cats={railCats}
        active={group ?? ""}
        onChange={(k) => setGroup(k || null)}
        noteTitle={`${movies.length} film`}
        noteText="I film si possono anche scaricare per la visione offline."
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="md:hidden">
          <GroupChips groups={groups} active={group} onChange={setGroup} total={movies.length} />
        </div>
        {filtered.length === 0 ? (
          <EmptyState icon={SearchX} title="Nessun film trovato" text={`Nessun risultato per “${query}”${group ? ` in ${group}` : ""}. Modifica la ricerca o scegli un'altra categoria.`} />
        ) : (
          <VirtualGrid
            items={filtered}
            minColWidth={120}
            aspect={1.5}
            infoHeight={58}
            gap={12}
            padX={16}
            resetKey={`${group ?? ""}|${query}`}
            itemKey={(m) => m.id}
            renderItem={(m, colW) => (
              <PosterCard
                item={m}
                kind="movie"
                colWidth={colW}
                onDownload={() => {
                  if (!m.url) {
                    useApp.getState().toast("info", "Stream non disponibile per questo film.");
                    return;
                  }
                  void startDownload({
                    id: m.id,
                    kind: "movie",
                    name: m.name,
                    logo: m.logo ?? null,
                    subtitle: [m.year, m.group].filter(Boolean).join(" · ") || "Film",
                  });
                }}
              />
            )}
          />
        )}
      </div>
    </div>
  );
}
