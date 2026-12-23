/**
 * Where each planet sits. Deterministic, so the same portfolio always draws the same picture. The biggest value sits on the
 * inner orbit; test networks take the outermost orbit. Size grows with the share of value but never falls under a minimum that
 * stays comfortable to touch.
 */
export interface PlanetInput {
  key: string
  /** Share of the portfolio, 0 to 1, or null when sizes carry no meaning (all planets are then the same size). */
  share: number | null
  testnet: boolean
}
export interface PlacedPlanet extends PlanetInput {
  x: number
  y: number
  r: number
  ring: number
}

export const VIEW = 940
export const CENTER = VIEW / 2
export const SUN_R = 46
export const R_MIN = 27
export const R_MAX = 48
const RINGS = [138, 218, 292, 366]
const CAPACITY = [3, 5, 8, 11]

export function radiusOf(share: number | null, testnet: boolean): number {
  if (share === null || testnet) return testnet ? R_MIN : 36
  return R_MIN + (R_MAX - R_MIN) * Math.sqrt(Math.max(0, Math.min(1, share)))
}

export function layoutPlanets(items: PlanetInput[]): PlacedPlanet[] {
  const main = items.filter((i) => !i.testnet).sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || a.key.localeCompare(b.key))
  const tests = items.filter((i) => i.testnet).sort((a, b) => a.key.localeCompare(b.key))
  const placed: PlacedPlanet[] = []
  let at = 0
  let ring = 0
  const put = (list: PlanetInput[], r: number, ringIndex: number) => {
    const offset = (ringIndex * Math.PI) / 5 - Math.PI / 2
    list.forEach((p, i) => {
      const a = offset + (2 * Math.PI * i) / Math.max(1, list.length)
      placed.push({ ...p, x: CENTER + Math.cos(a) * r, y: CENTER + Math.sin(a) * r, r: radiusOf(p.share, p.testnet), ring: ringIndex })
    })
  }
  while (at < main.length) {
    const cap = CAPACITY[ring] ?? 11
    const radius = RINGS[ring] ?? 366
    put(main.slice(at, at + cap), radius, ring)
    at += cap
    ring++
  }
  // Test networks on their own, outermost orbit.
  if (tests.length) put(tests, RINGS[Math.min(ring, RINGS.length - 1)] ?? 366, ring + 1)
  return placed
}
