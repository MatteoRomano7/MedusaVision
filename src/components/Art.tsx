import { useEffect, useState } from "react";
import { cx, initials, paletteFor } from "../lib/format";

interface ArtProps {
  src?: string | null;
  name: string;
  seed?: string;
  fit?: "contain" | "cover";
  className?: string;
  textClass?: string;
  mono?: boolean;
}

/**
 * Logo o locandina con fallback grafico generato (gradiente + iniziali).
 * Non inserisce mai URL di stream: `src` è solo l'immagine del logo/locandina.
 */
export function Art({ src, name, seed, fit = "contain", className, textClass, mono }: ArtProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setFailed(true)}
        className={cx("h-full w-full", fit === "cover" ? "object-cover" : "object-contain", className)}
      />
    );
  }
  const [a, b] = paletteFor(seed || name);
  return (
    <div
      className={cx(
        "flex h-full w-full items-center justify-center overflow-hidden text-white/95",
        mono ? "font-mono" : "font-extrabold tracking-tight",
        textClass,
      )}
      style={{ background: `linear-gradient(135deg, ${a} 0%, ${b} 100%)` }}
    >
      <span className="drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)]">{initials(name)}</span>
    </div>
  );
}
