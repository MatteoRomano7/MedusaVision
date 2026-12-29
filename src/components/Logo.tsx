export function Logo({ compact = false, size = 34 }: { compact?: boolean; size?: number }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <img src="/medusa-logo.png" width={size} height={size} alt="" className="shrink-0 rounded-[22%]" />
      {!compact && (
        <div className="leading-none">
          <div className="font-mono text-[17px] font-bold tracking-[0.1em] text-white">MedusaVision</div>
          <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.3em] text-white/45">streaming</div>
        </div>
      )}
    </div>
  );
}
