import { ORBITS, orbitPath } from './geometry'
import { ORBIT_COUNT } from './config'

const PATHS = Array.from({ length: ORBIT_COUNT }, (_, i) => orbitPath(i))

/** The six orbit lines. The outer one, which carries the test networks, has its own cooler tone. */
export function Orbits() {
  return (
    <g aria-hidden="true" data-part="orbits" fill="none" strokeLinecap="round">
      {PATHS.map((d, i) => {
        const outer = i === ORBITS.length - 1
        return (
          <path
            key={i}
            d={d}
            data-orbit={i + 1}
            stroke={outer ? 'var(--orbit-line-outer)' : 'var(--orbit-line)'}
            strokeOpacity={outer ? 0.8 : 'var(--orbit-line-op)'}
            strokeWidth={2.6}
            strokeDasharray="11 10"
          />
        )
      })}
    </g>
  )
}
