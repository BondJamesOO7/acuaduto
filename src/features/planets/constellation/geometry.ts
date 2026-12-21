/**
 * The shape of the six orbits and the place of the 18 planets, as plain numbers. No React here, so it is easy to test.
 *
 * An orbit is a slightly flattened ellipse that is tilted a little and carries two soft ripples, so no two orbits look alike
 * and none looks like a ruled circle. It is written as a radius for each angle (polar form), which gives two things for free:
 * a planet at angle a sits exactly on the line, and the outline is one smooth closed curve.
 */
export const VIEW = 1000
export const CENTER = VIEW / 2
export const CORE_R = 58
/** Room around the outer orbit so planets and halos are never cut. */
export const PAD = 36

interface Ripple {
  k: number
  amp: number
  phase: number
}
export interface OrbitShape {
  /** Semi-major axis. */
  a: number
  /** Flattening: semi-minor axis over semi-major axis. */
  e: number
  /** Tilt of the major axis, in degrees. */
  tilt: number
  ripples: Ripple[]
  /** Where the first slot sits, in degrees from 12 o'clock, turning clockwise. Each orbit has its own. */
  turn: number
}

/**
 * The turns are all different modulo 120 degrees (the gap between slots), and they alternate to either side, so a planet of one
 * orbit never lines up with a planet of another along a radius, and neighbours are never rotated the same way.
 */
export const ORBITS: readonly OrbitShape[] = [
  { a: 130, e: 0.93, tilt: -9, turn: 8, ripples: [{ k: 3, amp: 0.011, phase: 0.4 }, { k: 5, amp: 0.005, phase: 2.1 }] },
  { a: 202, e: 0.9, tilt: 12, turn: -24, ripples: [{ k: 2, amp: 0.012, phase: 1.7 }, { k: 4, amp: 0.006, phase: 0.3 }] },
  { a: 274, e: 0.94, tilt: -5, turn: 24, ripples: [{ k: 3, amp: 0.012, phase: 3.0 }, { k: 6, amp: 0.004, phase: 1.1 }] },
  { a: 346, e: 0.89, tilt: 16, turn: -8, ripples: [{ k: 2, amp: 0.013, phase: 0.9 }, { k: 5, amp: 0.005, phase: 2.6 }] },
  { a: 418, e: 0.92, tilt: -13, turn: 40, ripples: [{ k: 3, amp: 0.012, phase: 2.2 }, { k: 4, amp: 0.005, phase: 0.6 }] },
  { a: 490, e: 0.9, tilt: 6, turn: -40, ripples: [{ k: 2, amp: 0.011, phase: 1.3 }, { k: 5, amp: 0.005, phase: 3.4 }] },
]

/** The three places of an orbit, around 12, 4 and 8 o'clock. */
export const SLOT_DEG = [0, 120, 240] as const

const rad = (d: number) => (d * Math.PI) / 180

/** Distance from the core to the line of orbit `i` in the direction `phi` (radians, screen angle, 0 = 3 o'clock, clockwise). */
export function radiusAt(i: number, phi: number): number {
  const o = ORBITS[i]
  if (!o) throw new RangeError(`no orbit ${i}`)
  const b = o.a * o.e
  const t = phi - rad(o.tilt)
  const ellipse = (o.a * b) / Math.hypot(b * Math.cos(t), o.a * Math.sin(t))
  const ripple = o.ripples.reduce((sum, r) => sum + r.amp * Math.sin(r.k * phi + r.phase), 0)
  return ellipse * (1 + ripple)
}

export const pointAt = (i: number, phi: number): { x: number; y: number } => {
  const r = radiusAt(i, phi)
  return { x: CENTER + r * Math.cos(phi), y: CENTER + r * Math.sin(phi) }
}

/** The closed outline of an orbit as an SVG path. */
export function orbitPath(i: number, steps = 240): string {
  const pts: string[] = []
  for (let s = 0; s < steps; s++) {
    const p = pointAt(i, (2 * Math.PI * s) / steps)
    pts.push(`${s === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
  }
  return `${pts.join('')}Z`
}

/** Screen angle of a slot: 12 o'clock is straight up. */
export function slotAngle(orbit: number, slot: number): number {
  const o = ORBITS[orbit - 1]
  const s = SLOT_DEG[slot]
  if (!o || s === undefined) throw new RangeError(`no slot ${orbit}/${slot}`)
  return rad(-90 + o.turn + s)
}

export const PLANET_R = 38

export interface Placement {
  x: number
  y: number
  /** Radius of the planet, a touch larger lower on the screen: a hint of depth. */
  r: number
  /** Angle from 12 o'clock, clockwise, in degrees 0 to 360. */
  clock: number
}

/** `grow` enlarges the planets on small screens, where they would otherwise be tiny. The places stay the same. */
export function placeSlot(orbit: number, slot: number, grow = 1): Placement {
  const phi = slotAngle(orbit, slot)
  const p = pointAt(orbit - 1, phi)
  const depth = 1 + 0.06 * ((p.y - CENTER) / (VIEW / 2))
  const clock = ((((phi * 180) / Math.PI + 90) % 360) + 360) % 360
  return { x: p.x, y: p.y, r: PLANET_R * depth * grow, clock }
}

/** The square of the picture that holds everything with some room to spare. */
export const FRAME = { min: CENTER - ORBITS[ORBITS.length - 1].a - PAD - PLANET_R, size: 0 }
FRAME.size = (CENTER - FRAME.min) * 2
