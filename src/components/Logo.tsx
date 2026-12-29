export function Logo({ compact = false, size = 34 }: { compact?: boolean; size?: number }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg width={size} height={size} viewBox="0 0 64 64" className="shrink-0">
        <rect x="2" y="2" width="60" height="60" rx="14" fill="#000" stroke="rgba(255,255,255,0.55)" />
        <g fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round">
          <path d="M14 30 C10 20 18 12 24 16 M20 22 C16 12 28 8 30 14 M32 12 C34 6 42 8 40 15 M44 16 C52 12 56 22 48 24 M50 30 C56 24 54 36 48 36" />
          <circle cx="32" cy="34" r="12" />
          <path d="M27 31 v2 M37 31 v2 M28 40 q4 3 8 0" />
        </g>
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className="font-mono text-[19px] font-bold tracking-[0.12em] text-white">ROMMAT TV</div>
          <div className="mt-1 font-mono text-[9.5px] uppercase tracking-[0.3em] text-white/45">streaming</div>
        </div>
      )}
    </div>
  );
}
