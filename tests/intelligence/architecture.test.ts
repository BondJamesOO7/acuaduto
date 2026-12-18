import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** Static checks of the layer boundaries. They read the source files; they do not call anything. */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name)) out.push(p)
  }
  return out
}
const importsOf = (file: string) => [...readFileSync(file, 'utf8').matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
const uiDirs = ['src/features', 'src/app', 'src/ui', 'src/lib', 'src/services', 'src/hooks'].flatMap((d) => walk(d))

describe('layer boundaries', () => {
  test('screens and services never reach a source: no RPC client, no Blockscout, nothing from server/', () => {
    for (const file of uiDirs) {
      const source = readFileSync(file, 'utf8')
      expect(source).not.toMatch(/blockscout\.com|createPublicClient|from ['"]viem\/chains['"]/)
      for (const spec of importsOf(file)) {
        expect(`${file} -> ${spec}`).not.toMatch(/\/server\/|^.*-> (\.\.\/)+server|-> @\/server/)
        expect(`${file} -> ${spec}`).not.toMatch(/shared\/intelligence\/context/)
      }
    }
  })
  test('the interface reaches the Intelligence Core only as contracts (types) and through its API service, never an engine or a source', () => {
    for (const file of uiDirs) {
      for (const spec of importsOf(file)) {
        if (spec.startsWith('@/shared/intelligence')) expect(`${file} -> ${spec}`).toMatch(/-> @\/shared\/intelligence\/(product|reasoning)\/types$/)
        expect(`${file} -> ${spec}`).not.toMatch(/-> .*(context|interpretation|knowledge|dataLayer)/)
      }
    }
  })
  test('domain code in src/shared has no React, wagmi, DOM or browser storage', () => {
    for (const file of walk('src/shared')) {
      const source = readFileSync(file, 'utf8')
      for (const spec of importsOf(file)) expect(`${file}: ${spec}`).not.toMatch(/: (react|react-dom|wagmi|connectkit|lucide-react|@tanstack)/)
      expect(`${file}`).toBe(file)
      expect(source).not.toMatch(/\b(window|document|localStorage|sessionStorage|navigator)\b\./)
    }
  })
  test('the Context Engine and the validators depend only on the contracts, not on sources or the server', () => {
    for (const file of walk('src/shared/intelligence')) {
      for (const spec of importsOf(file)) expect(`${file} -> ${spec}`).not.toMatch(/-> .*(\bserver\/|\bapi\/|providers\/|blockscout|viem$)/)
    }
  })
  test('the Data Intelligence Layer reaches sources only through the engine, never through a provider module', () => {
    for (const file of walk('server/intelligence')) {
      for (const spec of importsOf(file)) expect(`${file} -> ${spec}`).not.toMatch(/providers\/blockscout|\/rpc\.js|\/http\.js|viem/)
    }
  })
  test('the engine never imports the Intelligence Core (dependencies point one way)', () => {
    for (const file of walk('server/engine')) for (const spec of importsOf(file)) expect(`${file} -> ${spec}`).not.toMatch(/intelligence/)
  })
  test('no import cycle inside the Intelligence Core', () => {
    const files = [...walk('src/shared/intelligence'), ...walk('server/intelligence')]
    const graph = new Map<string, string[]>()
    for (const f of files) {
      const dir = f.slice(0, f.lastIndexOf('/'))
      graph.set(f, importsOf(f).filter((s) => s.startsWith('.')).map((s) => join(dir, s).replace(/\.js$/, '.ts')).filter((p) => files.includes(p)))
    }
    const state = new Map<string, number>()
    const cycle: string[] = []
    const visit = (n: string, path: string[]) => {
      state.set(n, 1)
      for (const m of graph.get(n) ?? []) {
        if (state.get(m) === 1) cycle.push([...path, n, m].join(' -> '))
        else if (!state.get(m)) visit(m, [...path, n])
      }
      state.set(n, 2)
    }
    for (const f of files) if (!state.get(f)) visit(f, [])
    expect(cycle).toEqual([])
  })
  test('only Base Sepolia is active, and no new chain id or RPC URL was written into the core', () => {
    for (const file of [...walk('src/shared/intelligence'), ...walk('server/intelligence')]) {
      const source = readFileSync(file, 'utf8')
      expect(source).not.toMatch(/https?:\/\/[a-z0-9.-]*(rpc|infura|alchemy|quicknode|ankr)/i)
      expect(source).not.toMatch(/\b(11155111|8453)\b/)
    }
  })
})
