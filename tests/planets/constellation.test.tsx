import { describe, expect, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { Constellation } from '../../src/features/planets/constellation/Constellation'
import { CONSTELLATION, ORBIT_COUNT, PLANETS_PER_ORBIT, integrationOf, orbitNetworks } from '../../src/features/planets/constellation/config'
import { CENTER, CORE_R, FRAME, ORBITS, PLANET_R, SLOT_DEG, orbitPath, placeSlot, radiusAt } from '../../src/features/planets/constellation/geometry'
import { NETWORK_LOGOS } from '../../src/features/network/logos'
import { NETWORKS } from '../../src/shared/networks'
import { I18nProvider } from '../../src/lib/i18n'

const html = () => renderToString(<I18nProvider><Constellation label="Networks" onOpen={() => undefined} /></I18nProvider>)

const BRIEF: Record<number, string[]> = {
  1: ['Ethereum', 'Arbitrum', 'Polygon'],
  2: ['Base', 'BNB Chain', 'Avalanche'],
  3: ['Solana', 'Sui', 'Cardano'],
  4: ['HyperEVM', 'Arc', 'Robinhood Chain'],
  5: ['NEAR Protocol', 'TON', 'TRON'],
  6: ['Base Sepolia', 'Ethereum Sepolia', 'Arc Testnet'],
}
const all = Array.from({ length: ORBIT_COUNT }, (_, o) => Array.from({ length: PLANETS_PER_ORBIT }, (_, s) => ({ o: o + 1, s, ...placeSlot(o + 1, s) }))).flat()
const clockDiff = (a: number, b: number) => Math.min(Math.abs(a - b) % 360, 360 - (Math.abs(a - b) % 360))

describe('the constellation: which networks, on which orbit', () => {
  test('six orbits with three planets each, eighteen networks, none repeated, none missing', () => {
    expect(ORBIT_COUNT).toBe(6)
    expect(CONSTELLATION.length).toBe(18)
    expect(new Set(CONSTELLATION.map((n) => n.id)).size).toBe(18)
    expect(new Set(CONSTELLATION.map((n) => n.name)).size).toBe(18)
    for (let o = 1; o <= 6; o++) {
      expect(orbitNetworks(o).map((n) => n.name)).toEqual(BRIEF[o] ?? [])
      expect(new Set(orbitNetworks(o).map((n) => n.slot)).size).toBe(3)
    }
  })
  test('15 main networks and 3 test networks, and the test networks sit only on the outer orbit', () => {
    expect(CONSTELLATION.filter((n) => n.kind === 'main').length).toBe(15)
    const tests = CONSTELLATION.filter((n) => n.kind === 'testnet')
    expect(tests.length).toBe(3)
    expect(tests.every((n) => n.orbit === 6)).toBe(true)
    expect(CONSTELLATION.filter((n) => n.orbit === 6).every((n) => n.kind === 'testnet')).toBe(true)
  })
  test('every planet has its own logo asset, and the logo of a test network is the mark of its chain', () => {
    for (const n of CONSTELLATION) expect(n.logo.length).toBeGreaterThan(0)
    const files = readdirSync('src/assets/networks')
    for (const f of ['arbitrum', 'polygon', 'arc', 'robinhood', 'near', 'ton', 'tron', 'base', 'bnb', 'avalanche', 'cardano', 'ethereum', 'hyperevm', 'solana', 'sui']) expect(files).toContain(`${f}.svg`)
    expect(NETWORK_LOGOS['base-sepolia']).toBe(NETWORK_LOGOS.base)
    expect(NETWORK_LOGOS['ethereum-sepolia']).toBe(NETWORK_LOGOS.ethereum)
    expect(NETWORK_LOGOS['arc-testnet']).toBe(NETWORK_LOGOS.arc)
    // No two different chains share a mark.
    const mains = CONSTELLATION.filter((n) => n.kind === 'main').map((n) => n.logo)
    expect(new Set(mains).size).toBe(15)
  })
  test('the id of a planet is the registry key when the product reads the network, and the integration never says more than the registry', () => {
    for (const n of CONSTELLATION) {
      if (n.registryKey) {
        expect(n.registryKey).toBe(n.id)
        expect(NETWORKS.some((x) => x.key === n.registryKey)).toBe(true)
        expect(['active', 'limited']).toContain(integrationOf(n))
      } else expect(integrationOf(n)).toBe('planned')
    }
    // Planned means: no entry in the registry yet. This follows the registry, so it stays true as networks are added.
    expect(CONSTELLATION.filter((n) => integrationOf(n) === 'planned').map((n) => n.id).sort()).toEqual(CONSTELLATION.filter((n) => !NETWORKS.some((x) => x.key === n.id)).map((n) => n.id).sort())
    expect(CONSTELLATION.filter((n) => integrationOf(n) !== 'planned').length).toBe(CONSTELLATION.filter((n) => NETWORKS.some((x) => x.key === n.id && (x.state === 'active' || x.state === 'limited'))).length)
  })
})

describe('the shape of the orbits and the place of the planets', () => {
  test('the orbits are organic, not rigid circles, and no two of them touch', () => {
    let gap = Infinity
    for (let i = 0; i < ORBIT_COUNT; i++) {
      const rs = Array.from({ length: 360 }, (_, d) => radiusAt(i, (d * Math.PI) / 180))
      expect((Math.max(...rs) - Math.min(...rs)) / Math.max(...rs)).toBeGreaterThan(0.05)
      if (i > 0) for (let d = 0; d < 720; d++) gap = Math.min(gap, radiusAt(i, (d * Math.PI) / 360) - radiusAt(i - 1, (d * Math.PI) / 360))
    }
    expect(gap).toBeGreaterThan(24)
    expect(new Set(ORBITS.map((o) => o.tilt)).size).toBe(6)
    expect(orbitPath(2)).toBe(orbitPath(2))
  })
  test('each orbit has its own turn, they alternate sides, and no two orbits line up along a radius', () => {
    const turns = ORBITS.map((o) => o.turn)
    for (let i = 1; i < turns.length; i++) expect(Math.sign(turns[i] ?? 0)).not.toBe(Math.sign(turns[i - 1] ?? 0))
    const mod = turns.map((t) => ((t % 120) + 120) % 120)
    for (let i = 0; i < mod.length; i++) for (let j = i + 1; j < mod.length; j++) {
      const d = Math.abs((mod[i] ?? 0) - (mod[j] ?? 0))
      expect(Math.min(d, 120 - d)).toBeGreaterThanOrEqual(14)
    }
    for (const p of all) for (const q of all) if (p.o !== q.o) expect(clockDiff(p.clock, q.clock)).toBeGreaterThanOrEqual(14)
  })
  test('the slots stay around 12, 4 and 8 o\'clock', () => {
    for (const p of all) {
      const near = SLOT_DEG.some((s) => clockDiff(p.clock, s) <= 45)
      expect(near).toBe(true)
    }
  })
  test('planets keep their distance from each other and from the core, and stay inside the frame', () => {
    for (let i = 0; i < all.length; i++) {
      const p = all[i]
      if (!p) continue
      expect(Math.hypot(p.x - CENTER, p.y - CENTER) - p.r - CORE_R).toBeGreaterThan(14)
      expect(p.x - p.r).toBeGreaterThan(FRAME.min)
      expect(p.x + p.r).toBeLessThan(FRAME.min + FRAME.size)
      expect(p.y - p.r).toBeGreaterThan(FRAME.min)
      expect(p.y + p.r).toBeLessThan(FRAME.min + FRAME.size)
      for (const q of all.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y) - p.r - q.r).toBeGreaterThan(14)
    }
  })
  test('a planet sits exactly on the line of its orbit, and the larger phone size keeps the same places', () => {
    for (const p of all) {
      const phi = Math.atan2(p.y - CENTER, p.x - CENTER)
      expect(Math.hypot(p.x - CENTER, p.y - CENTER)).toBeCloseTo(radiusAt(p.o - 1, phi), 3)
    }
    const small = placeSlot(3, 1)
    const big = placeSlot(3, 1, 1.22)
    expect([big.x, big.y]).toEqual([small.x, small.y])
    expect(big.r).toBeCloseTo(small.r * 1.22, 6)
    // Even enlarged, planets never overlap.
    const grown = Array.from({ length: 18 }, (_, k) => placeSlot(Math.floor(k / 3) + 1, k % 3, 1.22))
    for (let i = 0; i < grown.length; i++) for (let j = i + 1; j < grown.length; j++) expect(Math.hypot((grown[i]?.x ?? 0) - (grown[j]?.x ?? 0), (grown[i]?.y ?? 0) - (grown[j]?.y ?? 0))).toBeGreaterThan((grown[i]?.r ?? 0) + (grown[j]?.r ?? 0))
    expect(PLANET_R).toBeGreaterThan(30)
  })
})

describe('what is drawn', () => {
  test('six orbit lines, eighteen real planets with logos, the Web3 core, and no written labels', () => {
    const h = html()
    expect((h.match(/data-orbit="\d"[^>]*stroke=/g) ?? []).length).toBe(6)
    expect((h.match(/<path[^>]*data-orbit="/g) ?? []).length).toBe(6)
    expect((h.match(/data-part="logo"/g) ?? []).length).toBe(18)
    expect((h.match(/data-network="/g) ?? []).length).toBe(18)
    expect(h).toContain('data-part="core"')
    expect(h).toContain('>Web3<')
    // The only <text> is the core. No names, figures or captions around the planets.
    expect((h.match(/<text/g) ?? []).length).toBe(1)
    for (let o = 1; o <= 6; o++) expect((h.match(new RegExp(`data-network="[a-z-]+" data-orbit="${o}"`, 'g')) ?? []).length).toBe(3)
  })
  test('planets that can be read are links; planned ones are not links, say so, and open nothing', () => {
    const h = html()
    const readable = CONSTELLATION.filter((n) => integrationOf(n) !== 'planned')
    expect((h.match(/<a /g) ?? []).length).toBe(readable.length)
    for (const id of CONSTELLATION.filter((n) => integrationOf(n) === 'planned').map((n) => n.id)) {
      const m = h.match(new RegExp(`<g data-network="${id}"[^>]*>`))
      expect(m).not.toBeNull()
      expect(m?.[0]).toContain('data-integration="planned"')
      expect(m?.[0]).toContain('role="img"')
      expect(h).not.toContain(`href="/networks/${id}"`)
    }
    if (CONSTELLATION.some((n) => integrationOf(n) === 'planned')) expect(h).toContain('not available yet')
    expect(h).toContain('(test network)')
  })
  test('test networks are told apart by tone and a halo, the main ones are not', () => {
    const h = html()
    expect((h.match(/fill="url\(#cs-test\)"/g) ?? []).length).toBe(3)
    expect((h.match(/fill="url\(#cs-planet\)"/g) ?? []).length).toBe(15)
  })
  test('colours come from the global theme tokens, in dark and in light, not from a theme of their own', () => {
    const css = readFileSync('src/index.css', 'utf8')
    for (const v of ['--orbit-line', '--planet-mid', '--space-glow']) expect(css.split(v + ':').length).toBeGreaterThanOrEqual(3)
    for (const v of ['--test-mid', '--badge-light', '--badge-dark']) expect(css).toContain(v + ':')
    const src = ['Constellation', 'Planet', 'Orbits'].map((f) => readFileSync(`src/features/planets/constellation/${f}.tsx`, 'utf8')).join('\n')
    expect(src).not.toContain('data-theme')
    expect(src).not.toContain('matchMedia')
  })
  test('the constellation only draws: it uses no service, no wallet, no portfolio and no network call', () => {
    for (const f of readdirSync('src/features/planets/constellation')) {
      const src = readFileSync(`src/features/planets/constellation/${f}`, 'utf8')
      expect(src).not.toMatch(/from '@\/(services|features\/portfolio|features\/wallets)/)
      expect(src).not.toMatch(/fetch\(|useQuery/)
    }
  })
})
