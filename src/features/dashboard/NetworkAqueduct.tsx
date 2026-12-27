import type { CSSProperties } from 'react'
import { Link } from '@/app/router'
import { NetworkChip } from '@/features/network/ui'
import { useI18n } from '@/lib/i18n'
import { NETWORKS } from '@/shared/networks'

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

function Aqueduct() {
  const arch = (x: number, y: number, w: number, h: number) => `M${x} ${y + h}V${y + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V${y + h}Z`
  const upper = Array.from({ length: 18 }, (_, i) => arch(6 + i * 33, 16, 24, 30)).join('')
  const lower = Array.from({ length: 9 }, (_, i) => arch(10 + i * 66, 62, 52, 58)).join('')
  return (
    <svg viewBox="0 0 600 120" className="block w-full" aria-hidden="true">
      <path fillRule="evenodd" fill="var(--stone)" d={`M0 10H600V52H0Z${upper}`} />
      <path fillRule="evenodd" fill="var(--stone)" d={`M0 52H600V120H0Z${lower}`} />
      <path fill="var(--shade)" d="M0 46H600V56H0ZM0 7H600V12H0Z" />
      <path fill="var(--water)" d="M0 2H600V7H0Z" />
      <path fill="none" stroke="var(--vein)" strokeWidth=".6" opacity=".55" d="M20 60q30 8 40 28t34 26M190 12q14 16 44 18t40 22M330 58q-8 22 18 34t20 28M470 10q22 26 60 24t50 20" />
    </svg>
  )
}

/** The front picture: a marble aqueduct that feeds one channel to each network the product can read. */
export function NetworkAqueduct() {
  const { t } = useI18n()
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
                <Link to={`/networks/${net.key}`} className="flex flex-col items-center gap-1">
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
    </nav>
  )
}
