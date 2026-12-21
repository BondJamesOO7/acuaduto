import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useI18n } from '@/lib/i18n'
import { CENTER, SUN_R, VIEW, layoutPlanets, type PlacedPlanet } from './layout'

export interface PlanetItem {
  key: string
  name: string
  logo: string
  color: string
  /** Share of the portfolio (0 to 1), or null when sizes mean nothing. */
  share: number | null
  /** Already written for the reader's language ("$1.2K"), or null. */
  valueLabel: string | null
  shareLabel: string | null
  testnet: boolean
  /** One more short fact for the summary ("2 assets without a price"). */
  note?: string | null
}

const mq = (q: string) => ({
  subscribe: (l: () => void) => {
    const m = window.matchMedia(q)
    m.addEventListener('change', l)
    return () => m.removeEventListener('change', l)
  },
  get: () => window.matchMedia(q).matches,
})
const narrowQ = mq('(max-width: 599px)')
const reduceQ = mq('(prefers-reduced-motion: reduce)')
const compactQ = mq('(max-width: 599px), (max-height: 500px)')
export const useNarrow = (): boolean => useSyncExternalStore(narrowQ.subscribe, narrowQ.get, () => false)
/** A phone, in either orientation. */
export const useCompact = (): boolean => useSyncExternalStore(compactQ.subscribe, compactQ.get, () => false)
export const useReducedMotion = (): boolean => useSyncExternalStore(reduceQ.subscribe, reduceQ.get, () => false)

const ZOOM_MS = 460
/** The name written under a planet, short enough not to run into its neighbour. The full name stays in the summary and the label. */
const SHORT: Record<string, string> = { avalanche: 'Avalanche', bnb: 'BNB Chain', 'ethereum-sepolia': 'Eth Sepolia', 'base-sepolia': 'Base Sepolia' }
const SCALE = 4.4

function Sun({ r }: { r: number }) {
  return (
    <g aria-hidden="true">
      <circle cx={CENTER} cy={CENTER} r={r + 14} fill="#F5A524" opacity="0.14" />
      <circle cx={CENTER} cy={CENTER} r={r} fill="url(#sun-fill)" />
      <text x={CENTER} y={CENTER + 5} textAnchor="middle" fontSize="15" fontWeight="700" fill="#3A2400">Web3</text>
    </g>
  )
}

/**
 * The networks as planets around a sun. A planet's size follows its share of the portfolio (never under a size that is easy to touch),
 * test networks sit on the outer orbit with a dashed edge. Selecting one zooms into it and then opens its page; with reduced motion
 * the page just opens. Every planet is a real link, so keyboard, middle click and screen readers work. On narrow screens the same
 * planets are laid out as a wrapping set of circles, so none of them gets tiny.
 */
export function PlanetSystem({ items, onOpen, label }: { items: PlanetItem[]; onOpen: (key: string) => void; label: string }) {
  const { t } = useI18n()
  const narrow = useNarrow()
  const reduced = useReducedMotion()
  const [active, setActive] = useState<string | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const byKey = new Map(items.map((i) => [i.key, i]))
  const open = (key: string) => {
    if (reduced) return onOpen(key)
    setLeaving(key)
    timer.current = window.setTimeout(() => onOpen(key), ZOOM_MS)
  }
  const click = (key: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    open(key)
  }
  const summary = (i: PlanetItem) => [i.name, i.testnet ? t('Test network') : null, i.valueLabel, i.shareLabel, i.note].filter(Boolean).join(' · ')
  const shown = active ? byKey.get(active) : undefined

  if (narrow) {
    const sorted = [...items].sort((a, b) => Number(a.testnet) - Number(b.testnet) || (b.share ?? 0) - (a.share ?? 0))
    return (
      <div role="group" aria-label={label}>
        <div className="flex justify-center" aria-hidden="true">
          <span className="flex size-14 items-center justify-center rounded-full text-xs font-bold" style={{ background: 'radial-gradient(circle at 35% 30%, #FFD66B, #F5A524 70%)', color: '#3A2400', boxShadow: '0 0 0 6px color-mix(in srgb, #F5A524 18%, transparent)' }}>Web3</span>
        </div>
        <ul className="mt-4 flex flex-wrap items-start justify-center gap-3">
          {sorted.map((i) => {
            const d = i.testnet ? 84 : Math.round(92 + 40 * Math.sqrt(i.share ?? 0.3))
            return (
              <li key={i.key}>
                <a
                  href={`/networks/${i.key}`}
                  onClick={click(i.key)}
                  aria-label={summary(i)}
                  className="flex flex-col items-center justify-center gap-0.5 rounded-full p-2 text-center transition-transform focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                  style={{ width: d, height: d, background: 'var(--surface-muted)', boxShadow: `inset 0 0 0 3px ${i.color}`, borderStyle: i.testnet ? 'dashed' : 'solid', transform: leaving === i.key ? 'scale(1.5)' : undefined, opacity: leaving && leaving !== i.key ? 0 : 1, transitionDuration: `${ZOOM_MS}ms` }}
                >
                  <img src={i.logo} alt="" width={28} height={28} className="size-7" />
                  <span className="max-w-full truncate text-[11px] font-semibold leading-tight" style={{ color: 'var(--ink)' }}>{i.name}</span>
                  <span className="text-[11px] tabular-nums leading-tight" style={{ color: 'var(--ink-2)' }}>{i.shareLabel ?? (i.testnet ? t('Test network') : '')}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  const placed = layoutPlanets(items.map((i) => ({ key: i.key, share: i.share, testnet: i.testnet })))
  const ringRadii = [...new Set(placed.map((p) => Math.round(Math.hypot(p.x - CENTER, p.y - CENTER))))]
  // Frame only the part that is used, so a few planets are not drawn small in a big empty picture.
  const reach = Math.max(SUN_R + 40, ...placed.map((p) => Math.hypot(p.x - CENTER, p.y - CENTER) + p.r + 44))
  const side = Math.min(VIEW, Math.max(380, Math.ceil(reach * 2)))
  const target = leaving ? placed.find((p) => p.key === leaving) : undefined
  const transform = target ? `translate(${CENTER - target.x * SCALE}px, ${CENTER - target.y * SCALE}px) scale(${SCALE})` : 'translate(0px, 0px) scale(1)'

  return (
    <div role="group" aria-label={label}>
      <svg viewBox={`${CENTER - side / 2} ${CENTER - side / 2} ${side} ${side}`} className="mx-auto block h-auto w-full max-w-[640px] overflow-visible" role="presentation">
        <defs>
          <radialGradient id="sun-fill" cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="#FFD66B" />
            <stop offset="70%" stopColor="#F5A524" />
          </radialGradient>
        </defs>
        <g style={{ transform, transformBox: 'view-box', transformOrigin: '0 0', transition: `transform ${ZOOM_MS}ms var(--ease-out)` }}>
          <g style={{ opacity: leaving ? 0 : 1, transition: 'opacity 260ms var(--ease-out)' }}>
            {ringRadii.map((r) => <circle key={r} cx={CENTER} cy={CENTER} r={r} fill="none" stroke="var(--border)" strokeWidth="1" strokeDasharray="2 6" />)}
            <Sun r={SUN_R} />
          </g>
          {placed.map((p: PlacedPlanet) => {
            const i = byKey.get(p.key)
            if (!i) return null
            const hit = Math.max(p.r, 34)
            const faded = leaving !== null && leaving !== p.key
            return (
              <a
                key={p.key}
                href={`/networks/${p.key}`}
                onClick={click(p.key)}
                onMouseEnter={() => setActive(p.key)}
                onMouseLeave={() => setActive((a) => (a === p.key ? null : a))}
                onFocus={() => setActive(p.key)}
                onBlur={() => setActive((a) => (a === p.key ? null : a))}
                aria-label={summary(i)}
                className="cursor-pointer outline-none [&:focus-visible>circle.ring]:stroke-[var(--accent)]"
                style={{ opacity: faded ? 0 : 1, transition: 'opacity 260ms var(--ease-out)' }}
              >
                <circle cx={p.x} cy={p.y} r={hit + 6} fill="transparent" />
                <circle cx={p.x} cy={p.y} r={p.r + 8} fill={i.color} opacity={active === p.key ? 0.28 : 0.12} style={{ transition: 'opacity 160ms' }} />
                <circle className="ring" cx={p.x} cy={p.y} r={p.r} fill="var(--surface-muted)" stroke={i.color} strokeWidth={i.testnet ? 2 : 3.5} strokeDasharray={i.testnet ? '5 4' : undefined} />
                <image href={i.logo} x={p.x - p.r * 0.5} y={p.y - p.r * 0.5} width={p.r} height={p.r} />
                <g style={{ opacity: leaving ? 0 : 1, transition: 'opacity 160ms' }}>
                <text x={p.x} y={p.y + p.r + 17} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--ink)">{SHORT[i.key] ?? i.name}</text>
                {i.shareLabel && <text x={p.x} y={p.y + p.r + 33} textAnchor="middle" fontSize="12" fill="var(--ink-2)">{i.shareLabel}</text>}
                {!i.shareLabel && i.testnet && <text x={p.x} y={p.y + p.r + 33} textAnchor="middle" fontSize="11" fill="var(--subtle)">{t('Test network')}</text>}
                </g>
              </a>
            )
          })}
        </g>
      </svg>
      <p role="status" aria-live="polite" className="min-h-6 text-center text-sm" style={{ color: 'var(--ink-2)' }}>
        {shown ? summary(shown) : t('Select a planet to open its network.')}
      </p>
    </div>
  )
}
