/** The product mark: a ring crossed by a line (a meridian). Drawn here, so it carries no outside artwork. */
export function AppLogo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <circle cx="32" cy="32" r="19" stroke="currentColor" strokeWidth="5" />
      <path d="M32 8v48" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
    </svg>
  )
}
