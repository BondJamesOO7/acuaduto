import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { familyOfAddress, networkByKey, parseNetworkAddress, type NetworkDef } from '../../src/shared/networks'
import { parseTonAddress } from '../../src/shared/ton'
import { parseTronAddress, tronFromHex, tronToHex } from '../../src/shared/tron'

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.(ts|tsx)$/.test(f) ? [join(dir, f)] : []))

// Found in production: saved TON addresses were dropped at start-up, because the address check used Node's Buffer, which the browser does not have
// when the saved list is read. Code that runs in the browser must not depend on it.
describe('code shared with the browser does not depend on Node globals', () => {
  test('no file under src uses Buffer', () => {
    for (const f of files('src')) {
      const src = readFileSync(f, 'utf8')
      expect([f, /\bBuffer\b/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))]).toEqual([f, false])
    }
  })
  test('TON and TRON addresses are checked, normalised and converted with no Buffer at all', () => {
    const saved = (globalThis as { Buffer?: unknown }).Buffer
    try {
      ;(globalThis as { Buffer?: unknown }).Buffer = undefined
      const A = 'UQAmdkI6NheiTIhGZX1c7sLJt9o2dXKxkpCMNsBaprmcIvTy'
      expect(parseTonAddress(A)).toBe(A)
      expect(parseTonAddress('0:2676423a3617a24c8846657d5ceec2c9b7da367572b192908c36c05aa6b99c22')).toBe(A)
      expect(parseNetworkAddress(networkByKey('ton') as NetworkDef, A)).toBe(A)
      expect(familyOfAddress(A)).toBe('ton')
      const T = 'TMuA6YqfCeX8EhbfYEg5y7S4DqzSJireY9'
      const hex = tronToHex(T)
      expect(hex).toBe('4182dd6b9966724ae2fdc79b416c7588da67ff1b35')
      expect(tronFromHex(hex)).toBe(T)
      expect(parseTronAddress(T)).toBe(T)
    } finally {
      ;(globalThis as { Buffer?: unknown }).Buffer = saved
    }
  })
})
