
import {
  ARM_COUNT,
  armPath,
  ORBITS,
  orbitPath,
} from './geometry'
import { ORBIT_COUNT } from './config'

const PATHS = Array.from(
  { length: ORBIT_COUNT },
  (_, i) => orbitPath(i),
)

const ARMS = Array.from(
  { length: ARM_COUNT },
  (_, slot) => armPath(slot),
)

/** Six circular orbits and three smooth spiral arms. */
export function Orbits() {
  return (
    <g
      aria-hidden="true"
      data-part="orbits"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* Six concentric circular orbits */}
      {PATHS.map((d, i) => {
        const outer = i === ORBITS.length - 1

        return (
          <path
            key={`orbit-${i}`}
            d={d}
            data-orbit={i + 1}
            stroke={
              outer
                ? 'var(--orbit-line-outer)'
                : 'var(--orbit-line)'
            }
            strokeOpacity={
              outer ? 0.8 : 'var(--orbit-line-op)'
            }
            strokeWidth={2.6}
            strokeDasharray="11 10"
          />
        )
      })}

      {/* Three spiral arms connecting the eighteen planets */}
      {ARMS.map((d, slot) => (
        <path
          key={`arm-${slot}`}
          d={d}
          data-arm={slot + 1}
          stroke="var(--orbit-line)"
          strokeOpacity={0.58}
          strokeWidth={3.2}
        />
      ))}
    </g>
  )
}
