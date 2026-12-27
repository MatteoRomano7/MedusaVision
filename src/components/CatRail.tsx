import { cx } from "../lib/format";

export interface CatEntry {
  key: string;
  label: string;
  count: number;
  color?: string;
}

export const CAT_COLORS = ["#f6c177", "#ff8a6b", "#b493ff", "#8fe0b4", "#6fd6ff"];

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
  return (
    <aside className="hidden w-[176px] shrink-0 flex-col border-r border-white/[.05] bg-ink2/40 px-2.5 pb-4 pt-5 md:flex xl:w-[212px] xl:px-3.5">
      <div className="px-1.5">
        {eyebrow && (
          <div className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold/75">{eyebrow}</div>
        )}
        <div className="mt-1 text-[16px] font-semibold tracking-tight text-white">{title}</div>
        {subtitle && <p className="mt-1.5 text-[11.5px] leading-relaxed text-mute">{subtitle}</p>}
      </div>

      <div className="no-scrollbar mt-5 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {cats.map((c) => {
          const on = active === c.key;
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => onChange(c.key)}
              className={cx(
                "group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12.5px] font-medium transition",
                on
                  ? "bg-gradient-to-r from-gold/[.16] via-gold/[.06] to-transparent text-gold2 shadow-[inset_0_0_0_1px_rgba(246,193,119,0.2)]"
                  : "text-mute hover:bg-white/[.04] hover:text-white",
              )}
            >
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ background: c.color ?? "#f6c177", opacity: on ? 1 : 0.7 }}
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
