import { useEffect, useMemo, useState } from "react";
import { SearchX, Tv } from "lucide-react";
import { ChannelCard } from "../components/Cards";
import { VirtualGrid } from "../components/VirtualGrid";
import { CatRail, CAT_COLORS, type CatEntry } from "../components/CatRail";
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

  const railCats = useMemo<CatEntry[]>(() => {
    const counts = new Map<string, number>();
    for (const c of live) {
      const g = c.group || "Senza categoria";
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return [
      { key: "", label: "Tutti i canali", count: live.length, color: CAT_COLORS[0] },
      ...groups.map((g, i) => ({ key: g, label: g, count: counts.get(g) ?? 0, color: CAT_COLORS[(i + 1) % CAT_COLORS.length] })),
    ];
  }, [live, groups]);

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
    <div className="flex h-full min-h-0">
      <CatRail
        eyebrow="LIVE"
        title="Canali"
        subtitle="Scegli una categoria per filtrare i canali."
        cats={railCats}
        active={group ?? ""}
        onChange={(k) => setGroup(k || null)}
        noteTitle={`${live.length} canali`}
        noteText="Sincronizza la sorgente per aggiornare l'elenco."
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="lg:hidden">
          <GroupChips groups={groups} active={group} onChange={setGroup} total={live.length} />
        </div>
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
    </div>
  );
}
