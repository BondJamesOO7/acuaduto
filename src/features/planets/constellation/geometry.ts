
/**
 * Geometry for the Web3 constellation.
 *
 * Six perfect concentric circular orbits carry eighteen planets.
 * Three spiral arms connect the planets, with each arm turning
 * clockwise as the orbit radius increases.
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
  /** Radius of the circular orbit. */
  a: number
  /** Kept for compatibility with existing geometry consumers. */
  e: number
  /** Kept for compatibility with existing geometry consumers. */
  tilt: number
  ripples: Ripple[]
  /** Clockwise rotation of the first slot, in degrees. */
  turn: number
}

/**
 * Six concentric circles.
 *
 * Each successive orbit advances its planets by 18 degrees clockwise.
 * This creates three continuous spiral arms, separated by 120 degrees.
 */
export const ORBITS: readonly OrbitShape[] = [
  { a: 130, e: 1, tilt: 0, turn: 0, ripples: [] },
  { a: 202, e: 1, tilt: 0, turn: 18, ripples: [] },
  { a: 274, e: 1, tilt: 0, turn: 36, ripples: [] },
  { a: 346, e: 1, tilt: 0, turn: 54, ripples: [] },
  { a: 418, e: 1, tilt: 0, turn: 72, ripples: [] },
  { a: 490, e: 1, tilt: 0, turn: 90, ripples: [] },
]

/** Three spiral arms, separated by 120 degrees. */
export const SLOT_DEG = [0, 120, 240] as const

export const ARM_COUNT = SLOT_DEG.length

const rad = (d: number) => (d * Math.PI) / 180

/**
 * Distance from the core to circular orbit `i`.
 * The angle argument is retained for API compatibility.
 */
export function radiusAt(i: number, _phi: number): number {
  const orbit = ORBITS[i]
  if (!orbit) throw new RangeError(`no orbit ${i}`)
  return orbit.a
}

/** Point on orbit `i`, using screen coordinates. */
export const pointAt = (
  i: number,
  phi: number,
): { x: number; y: number } => {
  const r = radiusAt(i, phi)

  return {
    x: CENTER + r * Math.cos(phi),
    y: CENTER + r * Math.sin(phi),
  }
}

/** The closed outline of a perfect circular orbit. */
export function orbitPath(i: number, steps = 240): string {
  if (!ORBITS[i]) throw new RangeError(`no orbit ${i}`)

  const pts: string[] = []

  for (let s = 0; s < steps; s++) {
    const phi = (2 * Math.PI * s) / steps
    const p = pointAt(i, phi)

    pts.push(
      `${s === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
    )
  }

  return `${pts.join('')}Z`
}

/** Screen angle of a slot: 12 o'clock is straight up. */
export function slotAngle(orbit: number, slot: number): number {
  const shape = ORBITS[orbit - 1]
  const slotOffset = SLOT_DEG[slot]

  if (!shape || slotOffset === undefined) {
    throw new RangeError(`no slot ${orbit}/${slot}`)
  }

  return rad(-90 + shape.turn + slotOffset)
}

export const PLANET_R = 30

export interface Placement {
  x: number
  y: number
  /** Radius of the planet, slightly larger lower on the screen. */
  r: number
  /** Angle from 12 o'clock, clockwise, in degrees 0 to 360. */
  clock: number
}

/**
 * Position of a planet.
 * The same coordinates are used by the spiral-arm paths.
 */
export function placeSlot(
  orbit: number,
  slot: number,
  grow = 1,
): Placement {
  const phi = slotAngle(orbit, slot)
  const p = pointAt(orbit - 1, phi)
  const depth = 1 + 0.06 * ((p.y - CENTER) / (VIEW / 2))
  const clock = ((((phi * 180) / Math.PI + 90) % 360) + 360) % 360

  return {
    x: p.x,
    y: p.y,
    r: PLANET_R * depth * grow,
    clock,
  }
}

interface Point {
  x: number
  y: number
}

const formatPoint = (p: Point) =>
  `${p.x.toFixed(2)} ${p.y.toFixed(2)}`

/**
 * Smooth Catmull-Rom interpolation converted to SVG cubic Bezier curves.
 * Every curve passes exactly through all six planet centers.
 */
function smoothPath(points: Point[]): string {
  if (points.length < 2) return ''

  let path = `M${formatPoint(points[0])}`

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[i + 2] ?? p2

    const c1 = {
      x: p1.x + (p2.x - p0.x) / 6,
      y: p1.y + (p2.y - p0.y) / 6,
    }

    const c2 = {
      x: p2.x - (p3.x - p1.x) / 6,
      y: p2.y - (p3.y - p1.y) / 6,
    }

    path += ` C${formatPoint(c1)},${formatPoint(c2)},${formatPoint(p2)}`
  }

  return path
}

/**
 * One spiral arm, passing through the center of one planet
 * on each of the six orbits.
 *
 * slot 0 = first arm
 * slot 1 = second arm
 * slot 2 = third arm
 */
export function armPath(slot: number): string {
  if (SLOT_DEG[slot] === undefined) {
    throw new RangeError(`no arm ${slot}`)
  }

  const points = ORBITS.map((_, orbitIndex) => {
    const phi = slotAngle(orbitIndex + 1, slot)
    return pointAt(orbitIndex, phi)
  })

  return smoothPath(points)
}

/** The square of the picture that holds everything with room to spare. */
export const FRAME = {
  min: CENTER - ORBITS[ORBITS.length - 1].a - PAD - PLANET_R,
  size: 0,
}

FRAME.size = (CENTER - FRAME.min) * 2
