import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
  return out
}
const importsOf = (file: string) => [...readFileSync(file, 'utf8').matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
const shared = walk('src/shared/intelligence/reasoning')
const server = walk('server/reasoning')

describe('boundaries of the AI Reasoning Engine', () => {
  test('the shared reasoning code is pure: no server code, no network, no environment, no storage, no clock of its own', () => {
    expect(shared.length).toBeGreaterThan(5)
    for (const f of shared) {
      const src = readFileSync(f, 'utf8')
      for (const spec of importsOf(f)) expect(`${f} -> ${spec}`).not.toMatch(/-> .*(\bserver\/|providers\/|viem|react|wagmi)/)
      expect(src).not.toMatch(/\bfetch\(|process\.env|import\.meta\.env|localStorage|sessionStorage|Date\.now\(|new Date\(\)/)
    }
  })

  test('only the adapter talks to a provider, only the config reads AI variables, and nothing is public (no VITE_ AI variable)', () => {
    for (const f of server) {
      const src = readFileSync(f, 'utf8')
      if (!f.endsWith('providers/openaiCompatible.ts')) expect(src).not.toMatch(/\bfetch\b\(|authorization/i)
      if (!f.endsWith('config.ts') && !f.endsWith('index.ts')) expect(src).not.toMatch(/process\.env/)
    }
    for (const f of [...walk('src'), ...walk('server'), ...walk('api'), 'vite.config.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/VITE_AI|VITE_.*API_KEY/)
  })

  test('the interface reaches the intelligence only through the API service and its contracts (types), never through an engine or a source', () => {
    for (const f of [...walk('src/features'), ...walk('src/app'), ...walk('src/ui'), ...walk('src/lib')]) {
      for (const spec of importsOf(f)) {
        if (spec.startsWith('@/shared/intelligence') || spec.startsWith('@/services/intelligence')) expect(`${f} -> ${spec}`).toMatch(/-> @\/(shared\/intelligence\/(product|reasoning)\/types|services\/intelligence)$/)
        expect(`${f} -> ${spec}`).not.toMatch(/-> .*(\bserver\/|reasoning\/(engine|validate|prompt|deterministic)|knowledge\/|interpretation\/)/)
      }
    }
    for (const f of [...shared, ...server]) for (const spec of importsOf(f)) expect(`${f} -> ${spec}`).not.toMatch(/-> .*(features|app\/|ui\/|services\/)/)
  })

  test('only the six intelligence endpoints import the intelligence code, and each only the shared endpoints module', () => {
    for (const f of walk('api')) {
      const specs = importsOf(f).filter((s) => /reasoning|intelligence/.test(s))
      if (f.startsWith('api/intelligence')) expect(specs).toEqual(['../../server/intelligence-api/endpoints.js'])
      else expect(specs).toEqual([])
    }
    expect(walk('api/intelligence').length).toBe(6)
  })

  test('the earlier engines were not changed to know about the reasoning engine', () => {
    for (const f of [...walk('src/shared/intelligence/interpretation'), ...walk('src/shared/intelligence/knowledge').filter((x) => !x.endsWith('/ai.ts')), ...walk('server/engine')]) {
      for (const spec of importsOf(f)) expect(`${f} -> ${spec}`).not.toMatch(/-> .*reasoning/)
    }
  })

  test('there is no secret in the repository sources', () => {
    for (const f of [...walk('src'), ...walk('server'), ...walk('tests'), ...walk('scripts')]) expect(readFileSync(f, 'utf8')).not.toMatch(/sk-[A-Za-z0-9]{20,}|nvapi-[A-Za-z0-9]{10,}|BEGIN (RSA |EC )?PRIVATE KEY/)
  })
})
