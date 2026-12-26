import { useEffect, useMemo, useState } from "react";
import { SearchX, Tv } from "lucide-react";
import { ChannelCard } from "../components/Cards";
import { VirtualGrid } from "../components/VirtualGrid";
import { EmptyState, GroupChips, groupList, matches, PrimaryButton } from "../components/Bits";
import { useApp } from "../lib/store";

export function LiveView() {
  const playlist = useApp((s) => s.playlist);
  const query = useApp((s) => s.query);
  const syncProfile = useApp((s) => s.syncProfile);
  const syncing = useApp((s) => s.syncing);
  const [group, setGroup] = useState<string | null>(null);

  const live = playlist?.live ?? [];
  const groups = useMemo(() => groupList(live), [live]);

  useEffect(() => {
    if (group && !groups.includes(group)) setGroup(null);
  }, [groups, group]);

  const filtered = useMemo(
    () => live.filter((c) => (!group || (c.group || "Senza categoria") === group) && matches(c, query)),
    [live, group, query],
  );

  if (!playlist || live.length === 0) {
    return (
      <EmptyState
        icon={Tv}
        title="Nessun canale live"
        text="Questo profilo non contiene canali. Sincronizza la sorgente oppure aggiungi una playlist M3U o un accesso Xtream Codes dalle impostazioni."
        action={<PrimaryButton onClick={() => void syncProfile()} disabled={syncing}>{syncing ? "Sincronizzo…" : "Sincronizza ora"}</PrimaryButton>}
      />
    );
  }

  return (
    <div className="flex h-full flex-col">
      <GroupChips groups={groups} active={group} onChange={setGroup} total={live.length} />
      {filtered.length === 0 ? (
        <EmptyState icon={SearchX} title="Nessun canale trovato" text={`Nessun risultato per “${query}”${group ? ` nel gruppo ${group}` : ""}. Prova con un altro nome o cancella la ricerca.`} />
      ) : (
        <VirtualGrid
          items={filtered}
          minColWidth={232}
          aspect={0.5625}
          infoHeight={92}
          gap={18}
          resetKey={`${group ?? ""}|${query}`}
          itemKey={(c) => c.id}
          renderItem={(ch, colW) => <ChannelCard ch={ch} colWidth={colW} />}
        />
      )}
    </div>
  );
}
