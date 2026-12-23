import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

// A wide table inside a grid cell pushed the whole page sideways on a phone (found on NEAR). The two cells must be allowed to shrink.
test('the two entry cards of Wallets can shrink, so a wide coverage table scrolls inside its card', () => {
  const src = readFileSync('src/features/portfolio/AccessModes.tsx', 'utf8')
  expect((src.match(/min-w-0/g) ?? []).length).toBeGreaterThanOrEqual(2)
  expect(readFileSync('src/features/portfolio/Coverage.tsx', 'utf8')).toContain('overflow-x-auto')
})
