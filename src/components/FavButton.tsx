import { Star } from "lucide-react";
import { cx } from "../lib/format";

interface Props {
  active: boolean;
  onToggle: () => void;
  className?: string;
  floating?: boolean;
  alwaysVisible?: boolean;
  size?: "sm" | "md";
}

export function FavButton({ active, onToggle, className, floating = true, alwaysVisible = false, size = "sm" }: Props) {
  return (
    <button
      type="button"
      title={active ? "Rimuovi dai preferiti" : "Aggiungi ai preferiti"}
      aria-label={active ? "Rimuovi dai preferiti" : "Aggiungi ai preferiti"}
      aria-pressed={active}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className={cx(
        "grid place-items-center rounded-full transition-all duration-200",
        size === "sm" ? "h-8 w-8" : "h-10 w-10",
        floating
          ? "border border-white/10 bg-black/55 backdrop-blur hover:bg-black/80 hover:scale-105"
          : "border border-white/10 bg-white/[.06] hover:bg-white/[.12]",
        active || alwaysVisible ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
        className,
      )}
    >
      <Star className={cx(size === "sm" ? "h-4 w-4" : "h-[18px] w-[18px]", active ? "fill-gold text-gold" : "text-white/85")} />
    </button>
  );
}
