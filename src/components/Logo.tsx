export function Logo({ compact = false, size = 34 }: { compact?: boolean; size?: number }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg width={size} height={size} viewBox="0 0 64 64" className="shrink-0 drop-shadow-[0_4px_14px_rgba(246,193,119,0.35)]">
        <defs>
          <linearGradient id="lg-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#191926" />
            <stop offset="1" stopColor="#0b0b13" />
          </linearGradient>
          <linearGradient id="lg-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#ffe6bd" />
            <stop offset="0.55" stopColor="#f6c177" />
            <stop offset="1" stopColor="#c98a45" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="17" fill="url(#lg-bg)" stroke="rgba(255,255,255,0.08)" />
        <circle cx="32" cy="32" r="22.5" fill="none" stroke="url(#lg-gold)" strokeWidth="2.6" opacity="0.95" />
        <path d="M26.5 21.5 L44 32 L26.5 42.5 Z" fill="url(#lg-gold)" />
      </svg>
      {!compact && (
        <div className="leading-none">
          <div className="text-[19px] font-bold tracking-tight text-white">
            ROMMAT<span className="text-gradient-gold font-extrabold">&nbsp;TV</span>
          </div>
          <div className="mt-1 text-[9.5px] font-medium uppercase tracking-[0.24em] text-mute/70">streaming suite</div>
        </div>
      )}
    </div>
  );
}
