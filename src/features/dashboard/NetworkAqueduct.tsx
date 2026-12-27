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
.aq-flow{stroke-dasharray:7 5;animation:aq-run 1.2s linear infinite}
.aq-ripple{animation:aq-run 4s linear infinite}
@keyframes aq-run{to{stroke-dashoffset:-48}}
.aq-letter{display:inline-block;white-space:pre;animation:aq-in .7s cubic-bezier(.2,.8,.2,1) both}
@keyframes aq-in{from{opacity:0;transform:translate(var(--dx),var(--dy))}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.aq-letter,.aq-flow,.aq-ripple{animation:none}}
`

const CX = 300
const CY = 96
const RX = 288
const RY = 74

/** A point of the oval wall: angle 0 is the right end, a quarter turn the front, and `lift` raises it. */
// The wall gets lower towards the two ends, which makes the sides round instead of straight.
const point = (angle: number, lift: number) => {
  const rise = lift * (0.3 + 0.7 * Math.sqrt(Math.abs(Math.sin(angle))))
  return `${(CX + RX * Math.cos(angle)).toFixed(1)} ${(CY + RY * Math.sin(angle) - rise).toFixed(1)}`
}
const curve = (from: number, to: number, lift: number) => Array.from({ length: 25 }, (_, i) => point(from + ((to - from) * i) / 24, lift)).join('L')
/** The band of wall between two heights, over part of the oval. */
const band = (from: number, to: number, bottom: number, top: number) => `M${curve(from, to, top)}L${curve(to, from, bottom)}Z`

/** A row of arches that follows the oval, so they narrow towards the ends by themselves. */
function arches(from: number, to: number, count: number, bottom: number, height: number) {
  const step = (to - from) / count
  return Array.from({ length: count }, (_, i) => {
    const a = from + step * (i + 0.2)
    const width = step * 0.6
    const head = Array.from({ length: 13 }, (_, k) => point(a + (width * k) / 12, bottom + height * (0.62 + 0.38 * Math.sin((Math.PI * k) / 12))))
    return `M${point(a, bottom)}L${head.join('L')}L${point(a + width, bottom)}Z`
  }).join('')
}

/** An oval arena of marble, like a Colosseum, holding the water that feeds the networks. */
function Aqueduct() {
  const front = [0, Math.PI] as const
  const back = [Math.PI, 2 * Math.PI] as const
  return (
    <div className="relative mx-auto w-full max-w-3xl" aria-hidden="true">
    <svg viewBox="0 -60 600 298" className="block w-full">
      <defs>
        <linearGradient id="aq-stone" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8f887a" />
          <stop offset="0.45" stopColor="#f3efe4" />
          <stop offset="1" stopColor="#9a9384" />
        </linearGradient>
        <radialGradient id="aq-pool">
          <stop offset="0" stopColor="#7cc8f5" />
          <stop offset="1" stopColor="#1f6fa8" />
        </radialGradient>
      </defs>
      {/* The far side, seen from inside. */}
      <path d={band(...back, 0, 70)} fill="#a39c8d" />
      <path d={arches(...back, 17, 8, 24)} fill="#4f4a40" />
      <path d={arches(...back, 17, 40, 22)} fill="#4f4a40" />
      <path d={band(...back, 68, 76)} fill="#e6e1d5" />
      <ellipse cx={CX} cy={CY} rx={RX - 34} ry={RY - 20} fill="url(#aq-pool)" />
      <ellipse className="aq-ripple" cx={CX} cy={CY} rx={RX - 90} ry={RY - 40} fill="none" stroke="#fff" strokeWidth="1.5" opacity=".5" strokeDasharray="30 22" />
      {/* The near side. */}
      <path d={band(...front, -58, 26)} fill="url(#aq-stone)" />
      <path d={arches(...front, 15, -52, 32)} fill="#353128" />
      <path d={arches(...front, 15, -12, 28)} fill="#353128" />
      <path d={band(...front, -62, -54)} fill="#e6e1d5" />
      <path d={band(...front, -18, -12)} fill="#e6e1d5" />
      <path d={band(...front, 20, 28)} fill="#f4f0e6" />
      {/* Rounded ends, joining the near and the far wall. */}
      {[CX - RX, CX + RX].map((x) => <ellipse key={x} cx={x} cy={CY - 3} rx="10" ry="23" fill="url(#aq-stone)" />)}
    </svg>
      {/* Drawn over the water in HTML, because a lean in depth does not work on SVG text. */}
      <span
        className="display absolute left-1/2 top-[51%] text-4xl font-bold sm:text-6xl"
        style={{ color: '#fff', textShadow: '0 3px 8px rgba(0,0,0,.5)', transform: 'translate(-50%, -50%) perspective(240px) rotateX(30deg)' }}
      >
        Web3
      </span>
    </div>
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
          {NETWORKS.map((net, i) => <path key={net.key} className="aq-flow" d={`M${place(i).x} 0V${place(i).y}`} stroke="var(--water)" strokeWidth="2" vectorEffect="non-scaling-stroke" opacity=".55" />)}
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
