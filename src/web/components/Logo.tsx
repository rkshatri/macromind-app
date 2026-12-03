/** A plate, split into its sections: the app's idea in one mark. */
export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false" className="logo-mark">
      <circle cx="32" cy="32" r="30" fill="var(--sage-700)" />
      <circle cx="32" cy="32" r="22" fill="var(--surface)" />
      <path d="M32 32V14a18 18 0 0 1 15.6 27Z" fill="var(--sage-700)" />
      <path d="M32 32l15.6 9A18 18 0 0 1 19 44.5Z" fill="var(--sage-400)" />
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
