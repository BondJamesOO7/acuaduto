import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { Link, navigate } from '@/app/router'
import { NetworkChip } from '@/features/network/ui'
import { useI18n } from '@/lib/i18n'
import { NETWORKS, type NetworkDef } from '@/shared/networks'

/** Where each letter comes from: down, up, left to right, right to left and the four diagonals. */
const FROM: Record<string, [number, number]> = {
  ethereum: [0, -1], solana: [0, 1], sui: [-1, 0], cardano: [1, 0],
  avalanche: [-1, -1], bnb: [-1, 1], polygon: [1, -1], arbitrum: [1, 1],
}
const DIRECTIONS = Object.values(FROM)
const SHORT: Record<string, string> = {
  'ethereum-sepolia': 'ETH Sepolia', avalanche: 'Avalanche', bnb: 'BNB Chain', arbitrum: 'Arbitrum', polygon: 'Polygon', 'robinhood-chain': 'Robinhood', near: 'NEAR',
}

/** Six columns and three rows, each row shifted, so the 18 channels never share a line. Both in percent. */
const place = (i: number) => ({ x: 7 + ((i % 6) * 3 + Math.floor(i / 6)) * (86 / 17), y: 12 + Math.floor(i / 6) * 33 })

const CSS = `
.aq{--stone:#d9d4c7;--shade:#b9b2a2;--vein:#8f897c;--water:#3b9ede}
.aq-letter{display:inline-block;white-space:pre;animation:aq-in .7s cubic-bezier(.2,.8,.2,1) both}
@keyframes aq-in{from{opacity:0;transform:translate(var(--dx),var(--dy))}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.aq-letter{animation:none}}
`

/** Three tiers of arches, drawn once per layer of depth: the layers behind show the thickness of the stone. */
function Aqueduct() {
  const arch = (x: number, y: number, w: number, h: number) => `M${x} ${y + h}V${y + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V${y + h}Z`
  const tier = (top: number, height: number, count: number, width: number) => {
    const step = 576 / count
    return `M0 ${top}H576V${top + height}H0Z` + Array.from({ length: count }, (_, i) => arch(i * step + (step - width) / 2, top + 7, width, height - 7)).join('')
  }
  const tiers = [tier(30, 34, 18, 22), tier(70, 70, 9, 48), tier(148, 96, 6, 76)]
  const ledges = 'M-4 24H580V32H-4ZM-4 63H580V72H-4ZM-4 139H580V150H-4ZM-6 242H582V252H-6Z'
  return (
    <svg viewBox="-8 0 608 264" className="block w-full drop-shadow-2xl" aria-hidden="true">
      <defs>
        <linearGradient id="aq-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f4f0e6" />
          <stop offset="1" stopColor="#c4bcaa" />
        </linearGradient>
      </defs>
      <ellipse cx="300" cy="254" rx="300" ry="8" fill="#000" opacity=".25" />
      {Array.from({ length: 9 }, (_, k) => 9 - k).map((depth) => (
        <g key={depth} transform={`translate(${depth * 1.8} ${-depth * 1.4})`} fill={depth > 4 ? '#6f685a' : '#8a8273'}>
          {tiers.map((d) => <path key={d} d={d} fillRule="evenodd" />)}
          <path d={ledges} />
        </g>
      ))}
      {tiers.map((d) => <path key={d} d={d} fillRule="evenodd" fill="url(#aq-front)" stroke="#9c9483" strokeWidth=".8" />)}
      <path d={ledges} fill="#e7e1d3" stroke="#9c9483" strokeWidth=".8" />
      <path d="M-4 24L12 11H596L580 24Z" fill="#d8d1c0" />
      <path d="M2 21L13 13H590L579 21Z" fill="var(--water)" />
      <path fill="none" stroke="#857d6d" strokeWidth=".7" opacity=".45" d="M14 80q34 10 42 40t30 34M176 152q20 26 50 24t36 40M330 74q-10 26 20 40t18 30M470 156q24 34 62 30t40 34" />
    </svg>
  )
}

/** The chosen network's name forms, letter by letter from its own direction, and then its page opens. */
function Reveal({ net, from, onDone }: { net: NetworkDef; from: [number, number]; onDone: () => void }) {
  useEffect(() => {
    const timer = setTimeout(onDone, 1500)
    return () => clearTimeout(timer)
  }, [onDone])
  return (
    <button type="button" onClick={onDone} className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 px-4" style={{ background: '#0a0d14' }}>
      <span className="scale-[2.5]"><NetworkChip net={net} /></span>
      <span className="sr-only">{net.name}</span>
      <span aria-hidden="true" className="display text-center text-4xl font-semibold sm:text-6xl" style={{ color: '#fff', textShadow: `0 0 24px ${net.color}` }}>
        {net.name.split(' ').map((word, w) => (
          <span key={w} className="inline-block whitespace-nowrap px-2">
            {[...word].map((letter, l) => (
              <span key={l} className="aq-letter" style={{ '--dx': `${from[0] * 90}px`, '--dy': `${from[1] * 90}px`, animationDelay: `${(w * 6 + l) * 60}ms` } as CSSProperties}>{letter}</span>
            ))}
          </span>
        ))}
      </span>
    </button>
  )
}

/** The front picture: a marble aqueduct that feeds one channel to each network the product can read. */
export function NetworkAqueduct() {
  const { t } = useI18n()
  const [picked, setPicked] = useState<{ net: NetworkDef; from: [number, number] } | null>(null)
  const open = useCallback(() => {
    if (picked) navigate(`/networks/${picked.net.key}`)
  }, [picked])
  return (
    <nav className="aq" aria-label={t('Networks')}>
      <style>{CSS}</style>
      <Aqueduct />
      <div className="relative h-72 sm:h-80">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
          {NETWORKS.map((net, i) => <path key={net.key} d={`M${place(i).x} 0V${place(i).y}`} stroke="var(--water)" strokeWidth="2" vectorEffect="non-scaling-stroke" opacity=".55" />)}
        </svg>
        <ul>
          {NETWORKS.map((net, i) => {
            const name = SHORT[net.key] ?? net.name
            const [dx, dy] = FROM[net.key] ?? DIRECTIONS[i % DIRECTIONS.length]
            return (
              <li key={net.key} className="absolute -translate-x-1/2 -translate-y-4" style={{ left: `${place(i).x}%`, top: `${place(i).y}%`, width: '15%' }}>
                <Link
                  to={`/networks/${net.key}`}
                  className="flex flex-col items-center gap-1"
                  onClick={(e) => {
                    // New tab clicks and reduced motion go straight to the page.
                    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
                    e.preventDefault()
                    setPicked({ net, from: [dx, dy] })
                  }}
                >
                  <NetworkChip net={net} />
                  <span className="sr-only">{name}</span>
                  <span aria-hidden="true" className="rounded px-0.5 text-center text-[10px] font-semibold leading-tight sm:text-xs" style={{ color: 'var(--ink)' }}>
                    {name.split(' ').map((word, w) => (
                      <span key={w} className="inline-block whitespace-nowrap px-px">
                        {[...word].map((letter, l) => (
                          <span key={l} className="aq-letter" style={{ '--dx': `${dx * 18}px`, '--dy': `${dy * 18}px`, animationDelay: `${(i % 6) * 120 + (w * 6 + l) * 55}ms` } as CSSProperties}>{letter}</span>
                        ))}
                      </span>
                    ))}
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
      {picked && <Reveal net={picked.net} from={picked.from} onDone={open} />}
    </nav>
  )
}
