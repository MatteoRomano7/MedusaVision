import { useEffect, useMemo, useState } from "react";
import { Delete, Lock, SearchX } from "lucide-react";
import { ChannelCard, PosterCard } from "../components/Cards";
import { VirtualGrid } from "../components/VirtualGrid";
import { CatRail, CAT_COLORS, type CatEntry } from "../components/CatRail";
import { EmptyState, groupList, matches } from "../components/Bits";
import { cx } from "../lib/format";
import { useApp } from "../lib/store";

type Tab = "live" | "movies" | "series";

const TABS: Array<{ key: Tab; label: string; all: string }> = [
  { key: "live", label: "Live", all: "Tutti i canali" },
  { key: "movies", label: "Film", all: "Tutti i film" },
  { key: "series", label: "Serie TV", all: "Tutte le serie" },
];

function PinPad() {
  const unlock = useApp((s) => s.unlockHidden);
  const [pin, setPin] = useState("");
  const [bad, setBad] = useState(false);

  const push = (d: string) => {
    setBad(false);
    setPin((p) => (p.length >= 4 ? p : p + d));
  };

  useEffect(() => {
    if (pin.length !== 4) return;
    const t = window.setTimeout(() => {
      if (!unlock(pin)) {
        setBad(true);
        setPin("");
      }
    }, 160);
    return () => window.clearTimeout(t);
  }, [pin, unlock]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        push(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setPin((p) => p.slice(0, -1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
  const keyCls =
    "grid h-12 w-16 place-items-center rounded-2xl border border-white/[.08] bg-white/[.05] text-[18px] font-semibold text-white transition hover:bg-white/[.12]";

  return (
    <div className="grid h-full place-items-center px-6">
      <div className="flex flex-col items-center">
        <span className="grid h-14 w-14 place-items-center rounded-2xl border border-gold/30 bg-gold/[.10] text-gold2">
          <Lock className="h-6 w-6" />
        </span>
        <h2 className="mt-4 text-[20px] font-semibold tracking-tight text-white">Categorie nascoste</h2>
        <p className="mt-1 text-[12.5px] text-mute">Inserisci il codice per continuare.</p>
        <div className="mt-5 flex gap-3" aria-live="polite">
          {[0, 1, 2, 3].map((i) => (
            <span
              key={i}
              className={cx(
                "h-3.5 w-3.5 rounded-full border transition",
                i < pin.length ? "border-gold bg-gold" : bad ? "border-red-400/70" : "border-white/25",
              )}
            />
          ))}
        </div>
        <p className={cx("mt-3 h-4 text-[12px] text-red-300", !bad && "invisible")}>Codice errato, riprova.</p>
        <div className="mt-3 grid grid-cols-3 gap-2.5">
          {keys.map((k, i) => (
            <button
              key={k}
              type="button"
              onClick={() => push(k)}
              data-dpad-autofocus={i === 4 ? "true" : undefined}
              className={keyCls}
            >
              {k}
            </button>
          ))}
          <span />
          <button type="button" onClick={() => push("0")} className={keyCls}>
            0
          </button>
          <button type="button" onClick={() => setPin((p) => p.slice(0, -1))} aria-label="Cancella" className={keyCls}>
            <Delete className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function HiddenView() {
  const unlocked = useApp((s) => s.hiddenUnlocked);
  if (!unlocked) return <PinPad />;
  return <HiddenContentView />;
}

function HiddenContentView() {
  const hidden = useApp((s) => s.hiddenContent);
  const query = useApp((s) => s.query);
  const [tab, setTab] = useState<Tab>("movies");
  const [group, setGroup] = useState<string | null>(null);

  const items = hidden[tab];
  const groups = useMemo(() => groupList(items as Array<{ group: string }>), [items]);
  const tabInfo = TABS.find((t) => t.key === tab) ?? TABS[0];

  useEffect(() => setGroup(null), [tab]);

  const railCats = useMemo<CatEntry[]>(() => {
    const counts = new Map<string, number>();
    for (const x of items) {
      const g = x.group || "Senza categoria";
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    return [
      { key: "", label: tabInfo.all, count: items.length, color: CAT_COLORS[0] },
      ...groups.map((g, i) => ({ key: g, label: g, count: counts.get(g) ?? 0, color: CAT_COLORS[(i + 1) % CAT_COLORS.length] })),
    ];
  }, [items, groups, tabInfo]);

  const filtered = useMemo(
    () => items.filter((x) => (!group || (x.group || "Senza categoria") === group) && matches(x, query)),
    [items, group, query],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-4 pb-1 pt-3">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            data-dpad-autofocus={t.key === tab ? "true" : undefined}
            className={cx(
              "inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-[13px] font-semibold transition",
              t.key === tab
                ? "border-gold/40 bg-gold/[.14] text-gold2"
                : "border-white/[.08] bg-white/[.04] text-white/80 hover:bg-white/[.1]",
            )}
          >
            {t.label}
            <span className="rounded-md bg-white/10 px-1.5 text-[10.5px] tabular-nums">{hidden[t.key].length}</span>
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1">
        <CatRail
          eyebrow="NASCOSTE"
          title={tabInfo.label}
          subtitle="Contenuti per adulti, protetti da codice."
          cats={railCats}
          active={group ?? ""}
          onChange={(k) => setGroup(k || null)}
          noteTitle={`${items.length} elementi`}
          noteText="Il blocco si riattiva quando esci da questa sezione."
        />
        <div className="flex min-w-0 flex-1 flex-col">
          {filtered.length === 0 ? (
            <EmptyState icon={SearchX} title="Niente da mostrare" text="Nessun contenuto in questa sezione per i filtri scelti." />
          ) : tab === "live" ? (
            <VirtualGrid
              items={hidden.live.filter((c) => (!group || (c.group || "Senza categoria") === group) && matches(c, query))}
              minColWidth={232}
              aspect={0.5625}
              infoHeight={92}
              gap={18}
              resetKey={`live|${group ?? ""}|${query}`}
              itemKey={(c) => c.id}
              renderItem={(ch, colW) => <ChannelCard ch={ch} colWidth={colW} />}
            />
          ) : (
            <VirtualGrid
              items={filtered as typeof hidden.movies}
              minColWidth={120}
              aspect={1.5}
              infoHeight={58}
              gap={12}
              padX={16}
              resetKey={`${tab}|${group ?? ""}|${query}`}
              itemKey={(m) => m.id}
              renderItem={(m, colW) => <PosterCard item={m} kind={tab === "series" ? "series" : "movie"} colWidth={colW} />}
            />
          )}
        </div>
      </div>
    </div>
  );
}
