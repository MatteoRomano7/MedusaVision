import { useEffect, useMemo, useState } from "react";
import { Clapperboard, SearchX } from "lucide-react";
import { PosterCard } from "../components/Cards";
import { VirtualGrid } from "../components/VirtualGrid";
import { EmptyState, GroupChips, groupList, matches, PrimaryButton } from "../components/Bits";
import { useApp } from "../lib/store";

export function MoviesView() {
  const playlist = useApp((s) => s.playlist);
  const query = useApp((s) => s.query);
  const syncProfile = useApp((s) => s.syncProfile);
  const syncing = useApp((s) => s.syncing);
  const [group, setGroup] = useState<string | null>(null);

  const movies = useMemo(() => playlist?.movies ?? [], [playlist]);
  const groups = useMemo(() => groupList(movies), [movies]);

  useEffect(() => {
    if (group && !groups.includes(group)) setGroup(null);
  }, [groups, group]);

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
    <div className="flex h-full flex-col">
      <GroupChips groups={groups} active={group} onChange={setGroup} total={movies.length} />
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
          renderItem={(m, colW) => <PosterCard item={m} kind="movie" colWidth={colW} />}
        />
      )}
    </div>
  );
}
