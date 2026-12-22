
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
 * One planet: a lit sphere with a larger, unobstructed network logo.
 * A subtle turquoise outline frames the logo without adding a background disc.
 * Test networks retain their distinct cool sphere and halo.
 */
export function Planet({ network, at, integration, href, onOpen, hidden, label }: PlanetProps) {
  const test = network.kind === 'testnet'
  const { x, y, r } = at

  const logo = r * 1.35
  const logoFrame = logo * 0.62

  const body = (
    <>
      <circle cx={x} cy={y} r={r + 14} fill="transparent" />

      <circle
        data-part="halo"
        cx={x}
        cy={y}
        r={r + (test ? 12 : 8)}
        fill={test ? 'var(--test-mid)' : 'var(--planet-mid)'}
        opacity={test ? 0.2 : 0.1}
      />

      <circle
        data-part="sphere"
        cx={x}
        cy={y}
        r={r}
        fill={test ? 'url(#cs-test)' : 'url(#cs-planet)'}
        stroke={test ? 'var(--test-rim)' : 'var(--planet-rim)'}
        strokeWidth={3.4}
      />

      <circle
        data-part="logo-outline"
        cx={x}
        cy={y}
        r={logoFrame}
        fill="none"
        stroke="var(--logo-outline)"
        strokeWidth={1.5}
        opacity={0.9}
      />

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
        className="cursor-pointer outline-none [&:focus-visible>circle[data-part=sphere]]:stroke-[var(--accent)] [&:hover>circle[data-part=halo]]:opacity-40"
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
