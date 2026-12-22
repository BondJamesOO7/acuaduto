
import {
  ORBITS,
  orbitPath,
} from './geometry'
import { ORBIT_COUNT } from './config'

const PATHS = Array.from(
  { length: ORBIT_COUNT },
  (_, i) => orbitPath(i),
)

/**
 * Six independent circular orbits.
 * Mainnet uses the turquoise colour; Testnet uses violet.
 * No lines connect planets or suggest relationships between networks.
 */
export function Orbits() {
  return (
    <g
      aria-hidden="true"
      data-part="orbits"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS.map((d, i) => {
        const testnet = i === ORBITS.length - 1

        return (
          <path
            key={`orbit-${i}`}
            d={d}
            data-orbit={i + 1}
            data-kind={testnet ? 'testnet' : 'mainnet'}
            stroke={
              testnet
                ? 'var(--orbit-line-testnet)'
                : 'var(--orbit-line-mainnet)'
            }
            strokeOpacity="var(--orbit-line-op)"
            strokeWidth={2.6}
            strokeDasharray="11 10"
          />
        )
      })}
    </g>
  )
}
