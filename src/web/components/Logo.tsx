/** A little Dutch oven on the boil. */
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="logo-mark">
      <rect width="64" height="64" rx="18" fill="var(--butter)" />
      <path d="M24 17c0-3 3-3 3-6M32 17c0-3 3-3 3-6M40 17c0-3 3-3 3-6" fill="none" stroke="var(--sage-deep)" strokeWidth="3" strokeLinecap="round" />
      <rect x="27" y="20" width="10" height="4" rx="2" fill="#7a3a22" />
      <path d="M13 27h38a2 2 0 012 2v0a2 2 0 01-2 2H13a2 2 0 01-2-2v0a2 2 0 012-2z" fill="#7a3a22" />
      <path d="M15 31h34v11a9 9 0 01-9 9H24a9 9 0 01-9-9z" fill="#c0603a" />
      <path d="M9 34h6M49 34h6" stroke="#7a3a22" strokeWidth="4" strokeLinecap="round" />
      <path d="M21 38h22" stroke="#fffcf3" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="0.1 5.4" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo-word">
        Macro<em>Mind</em>
      </span>
    </span>
  );
}
