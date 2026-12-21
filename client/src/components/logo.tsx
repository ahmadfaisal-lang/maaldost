export function Logo({ className = "", light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="9" fill={light ? "#E8C77A" : "#1E4D3A"} />
        <path d="M8 20c2.5-6 13.5-6 16 0" stroke={light ? "#1E4D3A" : "#E8C77A"} strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <circle cx="12" cy="13" r="1.8" fill={light ? "#1E4D3A" : "#E8C77A"} />
        <circle cx="20" cy="13" r="1.8" fill={light ? "#1E4D3A" : "#E8C77A"} />
        <path d="M6 10l3 2M26 10l-3 2" stroke={light ? "#1E4D3A" : "#E8C77A"} strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className={light ? "text-white" : "text-ink"}>
        Maal<span className={light ? "text-wheat" : "text-brand"}>Dost</span>
      </span>
    </span>
  );
}
