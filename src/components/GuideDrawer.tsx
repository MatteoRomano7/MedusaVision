import { useEffect } from "react";
import { Play, X } from "lucide-react";
import { Art } from "./Art";
import { EpgSchedule } from "./EpgSchedule";
import { useApp } from "../lib/store";

export function GuideDrawer() {
  const ch = useApp((s) => s.guideChannel);
  const closeGuide = useApp((s) => s.closeGuide);
  const playChannel = useApp((s) => s.playChannel);

  useEffect(() => {
    if (!ch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeGuide();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ch, closeGuide]);

  if (!ch) return null;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="anim-fade absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={closeGuide} />
      <aside data-dpad-scope="guide-drawer" className="anim-drawer relative flex h-full w-[480px] max-w-[92vw] flex-col border-l border-white/10 bg-[#0a0a0a]/95 shadow-[-30px_0_80px_rgba(0,0,0,0.7)] backdrop-blur-2xl">
        <div className="flex shrink-0 items-center gap-3 border-b border-white/[.07] px-5 py-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-white/[.07] bg-gradient-to-br from-white/[.06] to-transparent p-1.5">
            <Art src={ch.logo} name={ch.name} seed={ch.id} fit="contain" textClass="text-[12px]" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold tracking-tight text-white">{ch.name}</div>
            <div className="mt-0.5 truncate text-[10.5px] font-semibold uppercase tracking-[0.18em] text-gold/75">
              Guida EPG {ch.group ? `· ${ch.group}` : ""}
            </div>
          </div>
          <button
            type="button"
            onClick={closeGuide}
            aria-label="Chiudi guida"
            title="Chiudi (Esc)"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/[.08] bg-white/[.04] text-white/80 transition hover:border-white/20 hover:bg-white/[.09] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-2.5 px-5 py-3.5">
          <button
            type="button"
            data-dpad-autofocus
            onClick={() => {
              playChannel(ch);
              closeGuide();
            }}
            className="btn-gold inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
          >
            <Play className="h-4 w-4 fill-ink" /> Guarda {ch.name}
          </button>
        </div>

        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
          <EpgSchedule ch={ch} dense />
        </div>
      </aside>
    </div>
  );
}
