import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { cx } from "../lib/format";

interface Props<T> {
  items: T[];
  minColWidth: number;
  /** Rapporto altezza/larghezza dell'area immagine (0.5625 = 16:9, 1.5 = poster 2:3). */
  aspect: number;
  /** Altezza fissa del blocco testo sotto l'immagine. */
  infoHeight: number;
  gap?: number;
  padX?: number;
  resetKey?: string;
  itemKey: (item: T) => string;
  renderItem: (item: T, colWidth: number) => ReactNode;
  className?: string;
}

/**
 * Griglia virtualizzata: monta solo le righe visibili, così anche 100.000 canali
 * restano fluidi. Le misure si adattano alla larghezza della finestra.
 */
export function VirtualGrid<T>({
  items,
  minColWidth,
  aspect,
  infoHeight,
  gap = 18,
  padX = 28,
  resetKey = "",
  itemKey,
  renderItem,
  className,
}: Props<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cols = width > 0 ? Math.max(1, Math.floor((width - 2 * padX + gap) / (minColWidth + gap))) : 0;
  const colW = width > 0 && cols > 0 ? (width - 2 * padX - gap * (cols - 1)) / cols : minColWidth;
  const cellH = Math.round(colW * aspect + infoHeight);
  const rowH = cellH + gap;
  const rowCount = cols > 0 ? Math.ceil(items.length / cols) : 0;

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowH,
    overscan: 2,
  });

  useEffect(() => {
    virtualizer.measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowH, cols]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
    virtualizer.scrollToOffset(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  return (
    <div ref={scrollRef} className={cx("no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain", className)}>
      {items.length === 0 ? null : cols > 0 ? (
        <div style={{ height: virtualizer.getTotalSize() + gap * 2, width: "100%", position: "relative" }}>
          {virtualizer.getVirtualItems().map((vrow) => {
            const start = vrow.index * cols;
            const rowItems = items.slice(start, start + cols);
            return (
              <div
                key={vrow.key}
                className="absolute left-0 top-0 grid w-full"
                style={{
                  paddingLeft: padX,
                  paddingRight: padX,
                  gap,
                  transform: `translateY(${vrow.start + gap}px)`,
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  height: cellH,
                }}
              >
                {rowItems.map((item) => (
                  <div key={itemKey(item)} className="min-w-0 overflow-hidden" style={{ height: cellH }}>
                    {renderItem(item, colW)}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
