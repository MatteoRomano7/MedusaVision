import type { ComponentType, ReactNode } from "react";
import { cx, fold } from "../lib/format";

export function GroupChips({
  groups,
  active,
  onChange,
  total,
}: {
  groups: string[];
  active: string | null;
  onChange: (g: string | null) => void;
  total: number;
}) {
  if (groups.length <= 1) return null;
  return (
    <div
      className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto px-7 py-3"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
    >
      <Chip label="Tutti" count={total} active={active === null} onClick={() => onChange(null)} />
      {groups.map((g) => (
        <Chip key={g} label={g} active={active === g} onClick={() => onChange(g)} />
      ))}
    </div>
  );
}

function Chip({ label, count, active, onClick }: { label: string; count?: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-all",
        active
          ? "border-gold/45 bg-gold/[.14] text-gold2 shadow-[0_0_0_3px_rgba(255,255,255,0.06)]"
          : "border-white/[.07] bg-white/[.03] text-mute hover:border-white/15 hover:bg-white/[.06] hover:text-white",
      )}
    >
      {label}
      {count != null && <span className={cx("text-[10.5px] tabular-nums", active ? "text-gold/75" : "text-mute/55")}>{count}</span>}
    </button>
  );
}

export function groupList<T extends { group: string }>(items: T[]): string[] {
  const map = new Map<string, number>();
  for (const it of items) {
    const g = it.group || "Senza categoria";
    map.set(g, (map.get(g) ?? 0) + 1);
  }
  const collator = new Intl.Collator("it", { sensitivity: "base", numeric: true, ignorePunctuation: true });
  return [...map.keys()].sort((a, b) => {
    if (a === "Senza categoria") return 1;
    if (b === "Senza categoria") return -1;
    return collator.compare(a, b);
  });
}

export function matches(item: { name: string; group: string }, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  return fold(item.name).includes(q) || fold(item.group).includes(q);
}

export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-[300px] flex-1 flex-col items-center justify-center px-8 py-10 text-center">
      <div className="glass grid h-16 w-16 place-items-center rounded-2xl text-gold">
        <Icon className="h-7 w-7" />
      </div>
      <h2 className="mt-5 text-[17px] font-semibold tracking-tight text-white">{title}</h2>
      <p className="mt-1.5 max-w-[420px] text-[13px] leading-relaxed text-mute">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx("btn-gold rounded-xl px-5 py-2.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-50", className)}
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  disabled,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "rounded-xl border border-white/10 bg-white/[.04] px-5 py-2.5 text-[13px] font-medium text-white/85 transition hover:border-white/20 hover:bg-white/[.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
    >
      {children}
    </button>
  );
}
