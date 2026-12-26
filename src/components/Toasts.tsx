import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useApp } from "../lib/store";
import { cx } from "../lib/format";

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  const dismiss = useApp((s) => s.dismissToast);

  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[120] flex w-[360px] max-w-[calc(100vw-40px)] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={cx(
            "anim-pop pointer-events-auto glass flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] leading-snug shadow-2xl shadow-black/50",
            t.kind === "error" && "border-red-400/25",
            t.kind === "success" && "border-emerald-400/20",
          )}
          role="status"
        >
          {t.kind === "error" ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
          ) : t.kind === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-gold" />
          )}
          <div className="min-w-0 flex-1 text-white/90">{t.message}</div>
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            className="mt-0.5 rounded-md p-0.5 text-mute hover:bg-white/10 hover:text-white"
            aria-label="Chiudi notifica"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
