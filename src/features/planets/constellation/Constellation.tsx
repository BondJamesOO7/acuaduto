import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/lib/i18n'
import { useCompact, useReducedMotion } from '../PlanetSystem'
import { CONSTELLATION, integrationOf, type ConstellationNetwork } from './config'
import { Core } from './Core'
import { CENTER, FRAME, VIEW, placeSlot } from './geometry'
import { Orbits } from './Orbits'
import { Planet } from './Planet'

const ZOOM_MS = 460
const SCALE = 4.4

/** Everything the picture draws, computed once: where each planet sits and how far the product goes with it. */
const scene = (grow: number) => CONSTELLATION.map((network) => ({ network, at: placeSlot(network.orbit, network.slot, grow), integration: integrationOf(network) }))
const SCENE = scene(1)
/** On a phone the planets are drawn larger (same places) so the logos stay readable. */
const SCENE_COMPACT = scene(1.22)

/**
 * The Web3 constellation: the core, six orbits, eighteen planets. Pure structure: it draws and exposes each planet, and
 * leaves meaning to the pages. A planet the product can read is a real link and zooms into its page; a planet it cannot
 * read yet is drawn the same way but opens nothing. With reduced motion the page opens at once.
 */
export function Constellation({ onOpen, label }: { onOpen: (network: ConstellationNetwork) => void; label: string }) {
  const { t } = useI18n()
  const reduced = useReducedMotion()
  const compact = useCompact()
  const SCENE_NOW = compact ? SCENE_COMPACT : SCENE
  const [leaving, setLeaving] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const open = (id: string) => {
    const hit = SCENE_NOW.find((s) => s.network.id === id)
    if (!hit) return
    if (reduced) return onOpen(hit.network)
    setLeaving(id)
    timer.current = window.setTimeout(() => onOpen(hit.network), ZOOM_MS)
  }
  const target = leaving ? SCENE_NOW.find((s) => s.network.id === leaving)?.at : undefined
  const transform = target ? `translate(${CENTER - target.x * SCALE}px, ${CENTER - target.y * SCALE}px) scale(${SCALE})` : 'translate(0px, 0px) scale(1)'

  const nameOf = (n: ConstellationNetwork, integration: string) => {
    if (integration === 'planned') return t('{name}: not available yet', { name: n.name })
    return n.kind === 'testnet' ? t('{name} (test network)', { name: n.name }) : n.name
  }

  return (
    <div role="group" aria-label={label} className="constellation mx-auto w-full max-w-[min(100%,max(calc(100svh-9rem),460px),760px)]">
      <svg viewBox={`${FRAME.min} ${FRAME.min} ${FRAME.size} ${FRAME.size}`} className="block h-auto w-full overflow-visible" role="presentation" data-view={VIEW}>
        <defs>
          <radialGradient id="cs-core" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#FFD66B" />
            <stop offset="70%" stopColor="#F5A524" />
          </radialGradient>
          <radialGradient id="cs-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#F5A524" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#F5A524" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="cs-space" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--space-glow)" />
            <stop offset="100%" stopColor="var(--space-glow)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="cs-planet" cx="34%" cy="28%" r="80%">
            <stop offset="0%" stopColor="var(--planet-hi)" />
            <stop offset="55%" stopColor="var(--planet-mid)" />
            <stop offset="100%" stopColor="var(--planet-lo)" />
          </radialGradient>
          <radialGradient id="cs-test" cx="34%" cy="28%" r="80%">
            <stop offset="0%" stopColor="var(--test-hi)" />
            <stop offset="55%" stopColor="var(--test-mid)" />
            <stop offset="100%" stopColor="var(--test-lo)" />
          </radialGradient>
        </defs>
        <g style={{ transform, transformBox: 'view-box', transformOrigin: '0 0', transition: `transform ${ZOOM_MS}ms var(--ease-out)` }}>
          <g style={{ opacity: leaving ? 0 : 1, transition: 'opacity 260ms var(--ease-out)' }}>
            <circle cx={CENTER} cy={CENTER} r={FRAME.size / 2} fill="url(#cs-space)" aria-hidden="true" />
            <Orbits />
            <Core />
          </g>
          {SCENE_NOW.map(({ network, at, integration }) => (
            <Planet
              key={network.id}
              network={network}
              at={at}
              integration={integration}
              label={nameOf(network, integration)}
              href={integration === 'planned' ? undefined : `/networks/${network.registryKey}`}
              onOpen={open}
              hidden={leaving !== null && leaving !== network.id}
            />
          ))}
        </g>
      </svg>
    </div>
  )
}
