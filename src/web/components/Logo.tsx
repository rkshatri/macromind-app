export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="logo-mark">
      <rect width="64" height="64" rx="16" fill="var(--accent-strong)" />
      <path d="M15 47C15 29 27 16 49 15c1 22-12 34-30 34-2 0-3-1-4-2Z" fill="#fff" />
      <path d="M19 45 40 24M27 37h9M33 31l-1-7" fill="none" stroke="var(--accent-strong)" strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="36" cy="37" r="2.6" fill="var(--accent-strong)" />
      <circle cx="32" cy="24" r="2.6" fill="var(--accent-strong)" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-word">MacroMind</span>
    </span>
  );
}
