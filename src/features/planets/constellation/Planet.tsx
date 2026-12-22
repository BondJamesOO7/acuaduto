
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
 * One network planet with three distinct visual layers:
 * an atmospheric halo, a clean contrast disc and the original network logo.
 * Each logo keeps its original colors and proportions.
 */
export function Planet({
  network,
  at,
  integration,
  href,
  onOpen,
  hidden,
  label,
}: PlanetProps) {
  const test = network.kind === 'testnet'
  const { x, y, r } = at

  const badgeRadius = r * 0.88
  const logoSize = r * 1.42
  const haloRadius = r + (test ? 12 : 8)

  // Use the contrast choice already defined for each network in config.ts.
  const badgeFill =
    network.badge === 'dark'
      ? 'var(--badge-dark)'
      : 'var(--badge-light)'

  const body = (
    <>
      {/* Invisible hit area, preserving the existing interaction size. */}
      <circle cx={x} cy={y} r={r + 14} fill="transparent" />

      {/* Outer halo: turquoise for Mainnet, violet for Testnet. */}
      <circle
        data-part="halo"
        cx={x}
        cy={y}
        r={haloRadius}
        fill="none"
        stroke={test ? 'var(--test-mid)' : 'var(--planet-mid)'}
        strokeWidth={5}
        opacity={test ? 0.24 : 0.2}
      />

      {/* Opaque contrast disc, without a visible border. */}
      <circle
        data-part="badge"
        cx={x}
        cy={y}
        r={badgeRadius}
        fill={badgeFill}
        stroke="none"
      />

      {/* Original network logo, without filters or recoloring. */}
      <image
        data-part="logo"
        href={network.logo}
        x={x - logoSize / 2}
        y={y - logoSize / 2}
        width={logoSize}
        height={logoSize}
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
