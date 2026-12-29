import { useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { cx } from "../lib/format";

export interface CatEntry {
  key: string;
  label: string;
  count: number;
  color?: string;
}

export const CAT_COLORS = ["#e8e8e8", "#ff8a6b", "#b493ff", "#8fe0b4", "#6fd6ff"];

/** Rail laterale delle categorie, con conteggi e nota contestuale. */
export function CatRail({
  eyebrow,
  title,
  subtitle,
  cats,
  active,
  onChange,
  noteTitle,
  noteText,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  cats: CatEntry[];
  active: string;
  onChange: (key: string) => void;
  noteTitle?: string;
  noteText?: string;
}) {
  const [filter, setFilter] = useState("");
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const searchable = cats.length > 12;
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return cats;
    return cats.filter((c) => c.key === "" || c.label.toLowerCase().includes(q) || c.key === active);
  }, [cats, filter, active]);

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <aside className="hidden w-[196px] shrink-0 flex-col border-r border-white/[.05] bg-ink2/40 px-2.5 pb-4 pt-5 md:flex xl:w-[248px] xl:px-3.5">
      <div className="px-1.5">
        {eyebrow && (
          <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold/75">{eyebrow}</div>
        )}
        <div className="mt-1 text-[16px] font-semibold tracking-tight text-white">{title}</div>
        {subtitle && <p className="mt-1.5 text-[11.5px] leading-relaxed text-mute">{subtitle}</p>}
      </div>

      {searchable && (
        <div className="relative mt-4 px-0.5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-mute" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filtra categorie"
            aria-label="Filtra categorie"
            className="h-9 w-full rounded-xl border border-white/[.07] bg-white/[.04] pl-8 pr-8 text-[12px] text-white outline-none placeholder:text-mute/70 focus:border-gold/40"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter("")}
              aria-label="Cancella filtro"
              className="absolute right-2.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-full text-mute hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="no-scrollbar mt-3 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pb-2">
        {shown.length === 0 && <div className="px-2.5 py-3 text-[12px] text-mute">Nessuna categoria trovata.</div>}
        {shown.map((c) => {
          const on = active === c.key;
          return (
            <button
              key={c.key}
              ref={on ? activeRef : undefined}
              title={c.label}
              type="button"
              onClick={() => onChange(c.key)}
              className={cx(
                "group flex w-full shrink-0 items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium transition",
                on
                  ? "bg-gradient-to-r from-gold/[.16] via-gold/[.06] to-transparent text-gold2 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.2)]"
                  : "text-mute hover:bg-white/[.04] hover:text-white",
              )}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: c.color ?? "#e8e8e8", opacity: on ? 1 : 0.7 }}
              />
              <span className="min-w-0 flex-1 truncate">{c.label}</span>
              <span
                className={cx(
                  "rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                  on ? "bg-gold/15 text-gold2" : "bg-white/[.06] text-mute/80",
                )}
              >
                {c.count}
              </span>
            </button>
          );
        })}
      </div>

      {noteTitle && (
        <div className="mt-4 rounded-2xl border border-white/[.06] bg-white/[.03] p-3">
          <div className="text-[11px] font-semibold text-white/90">{noteTitle}</div>
          {noteText && <p className="mt-1 text-[10.5px] leading-relaxed text-mute">{noteText}</p>}
        </div>
      )}
    </aside>
  );
}
