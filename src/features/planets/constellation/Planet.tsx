
import type { ConstellationNetwork, Integration } from './config'
import type { Placement } from './geometry'

export interface PlanetProps {
  network: ConstellationNetwork
  at: Placement
  integration: Integration
  /** Set when the planet can be opened. A planned network has none, and nothing opens. */
  href?: string
  onOpen?: (id: string) => void
  /** Draws the planet away during the zoom of another planet. */
  hidden?: boolean
  label: string
}

/**
 * One network planet with three distinct visual layers:
 * a compact atmospheric halo, a contrast disc and the original network logo.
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
  const base = network.id === 'base' || network.id === 'base-sepolia'
  // Base is a solid square, so it is drawn smaller. The TON shape sits high in its box.
  const logoSize = network.id === 'thorchain' ? r * 1.42 : base ? r * 0.95 : r * 1.72
  const nudge = network.id === 'ton' ? r * 0.12 : 0
  const haloRadius = r + (test ? 4 : 3)

  // Bright logos need a dark disc to stay sharp; dark ones and Base need a light disc. Both in either theme.
  const badgeFill =
    base || network.id === 'arc' || network.id === 'arc-testnet'
      ? 'var(--badge-light)'
      : network.id === 'near' || network.id === 'robinhood-chain' || network.id === 'hyperevm'
        ? '#0b1118'
        : 'var(--planet-badge)'

  const body = (
    <>
      {/* Invisible hit area, preserving the existing interaction size. */}
      <circle cx={x} cy={y} r={r + 14} fill="transparent" />

      {/* Compact halo: turquoise for Mainnet, violet for Testnet. */}
      <circle
        data-part="halo"
        cx={x}
        cy={y}
        r={haloRadius}
        fill="none"
        stroke={test ? 'var(--test-mid)' : 'var(--planet-mid)'}
        strokeWidth={2}
        opacity={test ? 0.3 : 0.26}
      />

      {/* Contrast disc, with a dedicated light disc for Arc. */}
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
        y={y - logoSize / 2 + nudge}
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
