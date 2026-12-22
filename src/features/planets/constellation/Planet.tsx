
import type { ConstellationNetwork, Integration } from './config'
import type { Placement } from './geometry'

export interface PlanetProps {
  network: ConstellationNetwork
  at: Placement
  integration: Integration
  /** Set when the planet can be opened. A planned network has none, and nothing happens. */
  href?: string
  onOpen?: (id: string) => void
  /** Draws the planet away (during the zoom of another planet). */
  hidden?: boolean
  label: string
}

/**
 * One network planet with three clear visual layers:
 * a subtle outer halo, an opaque neutral badge and the original network logo.
 * The badge keeps orbit lines away from the logo and provides consistent contrast
 * in both themes without recolouring the network brand.
 */
export function Planet({ network, at, integration, href, onOpen, hidden, label }: PlanetProps) {
  const test = network.kind === 'testnet'
  const { x, y, r } = at

  const badge = r * 0.88
  const logo = r * 1.42
  const halo = r + (test ? 12 : 8)

  const body = (
    <>
      {/* Invisible hit area, preserving the existing interaction size. */}
      <circle cx={x} cy={y} r={r + 14} fill="transparent" />

      {/* Outer halo: turquoise for Mainnet, violet for Testnet. */}
      <circle
        data-part="halo"
        cx={x}
        cy={y}
        r={halo}
        fill="none"
        stroke={test ? 'var(--test-mid)' : 'var(--planet-mid)'}
        strokeWidth={5}
        opacity={test ? 0.24 : 0.2}
      />

      {/* Neutral opaque badge: separates the logo from the orbit lines. */}
      <circle
        data-part="badge"
        cx={x}
        cy={y}
        r={badge}
        fill="var(--surface-muted)"
        stroke="var(--border-strong)"
        strokeWidth={1.4}
      />

      {/* Original network logo, enlarged and never filtered or recoloured. */}
      <image
        data-part="logo"
        href={network.logo}
        x={x - logo / 2}
        y={y - logo / 2}
        width={logo}
        height={logo}
        preserveAspectRatio="xMidYMid meet"
      />

      <title>{label}</title>
    </>
  )

  const common = {
    'data-network': network.id,
    'data-orbit': network.orbit,
    'data-slot': network.slot,
    'data-kind': network.kind,
    'data-integration': integration,
    style: {
      opacity: hidden ? 0 : 1,
      transition: 'opacity 260ms var(--ease-out)',
    },
  }

  if (href) {
    return (
      <a
        {...common}
        href={href}
        aria-label={label}
        className="cursor-pointer outline-none [&:focus-visible>circle[data-part=badge]]:stroke-[var(--accent)] [&:hover>circle[data-part=halo]]:opacity-40"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
          e.preventDefault()
          onOpen?.(network.id)
        }}
      >
        {body}
      </a>
    )
  }

  return (
    <g {...common} role="img" aria-label={label}>
      {body}
    </g>
  )
}
