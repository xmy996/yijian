import Link from "next/link";

export function BrandLogo({ showSlogan = true }: { showSlogan?: boolean }) {
  return (
    <Link href="/" className="flex shrink-0 items-center gap-2.5">
      <svg viewBox="0 0 44 40" className="h-9 w-10" aria-hidden="true">
        <defs>
          <linearGradient id="yj-ink" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#f97316" />
            <stop offset="100%" stopColor="#ea580c" />
          </linearGradient>
        </defs>
        {/* 两个交叠的对话气泡，重叠处形成“见”的意象 */}
        <path
          d="M4 6.5A4.5 4.5 0 0 1 8.5 2h18A4.5 4.5 0 0 1 31 6.5v10A4.5 4.5 0 0 1 26.5 21H14.2l-6.5 5.2V21H8.5A4.5 4.5 0 0 1 4 16.5z"
          fill="url(#yj-ink)"
          opacity="0.95"
        />
        <path
          d="M20 15.2A4.2 4.2 0 0 1 24.2 11h12A4.2 4.2 0 0 1 40.4 15.2v8.4a4.2 4.2 0 0 1-4.2 4.2h-1.5v5.4l-5.6-5.4h-4.9a4.2 4.2 0 0 1-4.2-4.2z"
          fill="#0f766e"
          opacity="0.9"
        />
        <circle cx="13" cy="11.5" r="1.6" fill="#fff7ed" />
        <circle cx="18.5" cy="11.5" r="1.6" fill="#fff7ed" />
        <circle cx="24" cy="11.5" r="1.6" fill="#fff7ed" />
        <path d="M12 16h12" stroke="#fff7ed" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
      </svg>
      <span className="leading-tight">
        <span className="block text-base font-semibold tracking-wide text-stone-900">议见</span>
        {showSlogan && (
          <span className="block text-[11px] tracking-[0.18em] text-orange-700/80">直到谈拢</span>
        )}
      </span>
    </Link>
  );
}
