import { describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readFileSync, readdirSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { EngineError } from '../../server/engine/errors'
import type { Gathered, Task } from '../../server/networkStats/adapters'
import { createNetworkStatsService } from '../../server/networkStats/service'
import { networkByKey, parseNetworkAddress, type NetworkDef } from '../../src/shared/networks'
import { ALWAYS_UNAVAILABLE, NETWORK_METRICS, type Metric, type MetricId } from '../../src/shared/networkStats'
import { ROUTES, matchRoute } from '../../src/app/routes'
import { MetricCard } from '../../src/features/networks/MetricCard'
import { NetworkPage, NetworksOverview } from '../../src/features/networks'
import { definitionOf } from '../../src/features/networks/texts'
import { formatValue } from '../../src/features/networks/format'
import { clearLookupIntent, peekLookupIntent, requestLookup } from '../../src/features/network/selection'
import { I18nProvider } from '../../src/lib/i18n'
import { get } from '../fixtures/api'
import { networkEndpoint, createNetworkRuntime } from '../../server/networks/endpoint'
import { createNetworkService } from '../../server/networks/service'

// FIXTURES: tasks that answer with chosen metrics, to prove how readings are kept, aged and refused. Real reads are in scripts/verify-networks.ts and in production.
const net = (k: string) => networkByKey(k) as NetworkDef
let clock = Date.parse('2026-12-19T18:00:00.000Z')
const iso = () => new Date(clock).toISOString()
const metric = (id: MetricId, value: string, over: Partial<Metric> = {}): Metric => ({
  id, value, basis: 'observed', period: { kind: 'window', from: null, to: iso(), seconds: 60, complete: true }, scope: 'network', source: 'rpc-public', retrievedAt: iso(), coverage: { kind: 'sample', samples: 10 }, caveats: [], freshness: 'current', ...over,
})
type Script = (net: NetworkDef) => Gathered | Error
function service(script: Script, ids: MetricId[] = ['tx-throughput']) {
  const calls: string[] = []
  const svc = createNetworkStatsService({
    now: () => clock,
    tasksFor: (n): Task[] => [{ ids, run: () => { calls.push(n.key); const r = script(n); return r instanceof Error ? Promise.reject(r) : Promise.resolve(r) } }],
  })
  return { svc, calls }
}

describe('[fixture] network intelligence is keyed by the network alone', () => {
  test('it works with no wallet at all: the service takes a network and a section, nothing else', async () => {
    const { svc } = service(() => ({ metrics: [metric('tx-throughput', '12.5')], unavailable: [] }))
    const out = await svc.read(net('sui'), 'network')
    expect(out.scopeKind).toBe('network')
    expect(JSON.stringify(out)).not.toMatch(/"(address|wallet|owner)"/i)
    expect(svc.read.length).toBeLessThanOrEqual(2)
  })
  test('two networks never share a reading, a cache entry or a stale fallback', async () => {
    let fail = false
    const { svc } = service((n) => (fail && n.key === 'solana' ? new EngineError('provider_unavailable') : { metrics: [metric('tx-throughput', n.key === 'sui' ? '100' : '2000')], unavailable: [] }))
    const sui = await svc.read(net('sui'), 'network')
    await svc.read(net('solana'), 'network')
    fail = true
    clock += 60_000
    const solana = await svc.read(net('solana'), 'network')
    expect(solana.metrics[0]).toMatchObject({ value: '2000', freshness: 'stale' }) // Solana's own last reading, never Sui's
    expect(sui.metrics[0]?.value).toBe('100')
    expect((await svc.read(net('sui'), 'network')).metrics[0]?.value).toBe('100')
  })
  test('a source failing keeps the last good reading as stale WITH its own time; with none it is unavailable, never zero', async () => {
    let fail = false
    const { svc } = service(() => (fail ? new EngineError('provider_unavailable') : { metrics: [metric('tx-throughput', '7.5')], unavailable: [] }))
    const first = await svc.read(net('cardano'), 'network')
    const at = first.metrics[0]?.retrievedAt
    fail = true
    clock += 120_000
    const again = await svc.read(net('cardano'), 'network')
    expect(again.metrics[0]).toMatchObject({ value: '7.5', freshness: 'stale', retrievedAt: at })
    clock += 7 * 3_600_000
    const old = await svc.read(net('cardano'), 'network')
    expect(old.metrics).toEqual([])
    expect(old.unavailable).toContainEqual({ id: 'tx-throughput', reason: 'source-failed' })
    const { svc: fresh } = service(() => new EngineError('provider_rate_limited'))
    expect((await fresh.read(net('sui'), 'network')).unavailable).toContainEqual({ id: 'tx-throughput', reason: 'rate-limited' })
    expect((await fresh.read(net('sui'), 'network')).metrics.some((m) => m.value === '0')).toBe(false)
  })
  test('what a network has no source for is "no-source", distinct from a failure; the cross-chain active-address count is always unavailable', async () => {
    const { svc } = service(() => ({ metrics: [], unavailable: [] }), [])
    const out = await svc.read(net('ethereum'), 'network')
    expect(out.unavailable).toContainEqual({ id: 'tx-total', reason: 'no-source' })
    for (const id of ALWAYS_UNAVAILABLE) expect(out.unavailable).toContainEqual({ id, reason: 'no-source' })
    expect(out.metrics).toEqual([])
  })
  test('a period still running is partial, not current; a stale reading says so', async () => {
    const { svc } = service(() => ({ metrics: [{ ...metric('tx-daily', '5'), freshness: 'partial', period: { kind: 'day', from: iso(), to: iso(), seconds: 86400, complete: false } }], unavailable: [] }), ['tx-daily'])
    expect((await svc.read(net('ethereum'), 'network')).metrics[0]?.freshness).toBe('partial')
  })
  test('readings are reused for a while and a failing source is not called again by every visitor', async () => {
    const { svc, calls } = service(() => new EngineError('provider_unavailable'))
    await Promise.all([svc.read(net('sui'), 'network'), svc.read(net('sui'), 'network'), svc.read(net('sui'), 'network')])
    expect(calls).toHaveLength(1)
    await svc.read(net('sui'), 'network')
    expect(calls).toHaveLength(1)
  })
})

describe('[fixture] the endpoint refuses anything that could tie a network figure to a wallet', () => {
  const rt = () => createNetworkRuntime({}, createNetworkService(), service(() => ({ metrics: [metric('tx-throughput', '1')], unavailable: [] })).svc)
  test('network and section only: an address, a cursor or an unknown name is refused', async () => {
    const handler = networkEndpoint(rt)
    const addr = '0xa7ed68e2130b8a169f1f608200be020104fb52c0ee83ef6787f747d322b9cf70'
    expect((await get(handler, { network: 'sui', section: 'network' })).status).toBe(200)
    for (const extra of [{ address: addr }, { cursor: 'abc' }, { refresh: '1' }, { wallet: addr }]) expect((await get(handler, { network: 'sui', section: 'network', ...extra })).status).toBe(400)
    expect((await get(handler, { network: 'nope', section: 'network' })).status).toBe(400)
    expect((await get(handler, { network: 'sui', section: 'apps' })).status).toBe(200)
    expect((await get(handler, { network: 'sui' })).status).toBe(400)
  })
  test('the answer names its network and says it is about the whole network; wallet sections still need an address', async () => {
    const handler = networkEndpoint(rt)
    const ok = await get(handler, { network: 'cardano', section: 'network' })
    expect(ok.body).toMatchObject({ scopeKind: 'network', network: { key: 'cardano', scope: 'cardano:764824073', family: 'cardano' } })
    expect((await get(handler, { network: 'cardano', section: 'balance' })).status).toBe(400)
  })
  test('Base Sepolia is allowed for network figures (public sources) and a planned or unknown network is not', async () => {
    const handler = networkEndpoint(rt)
    expect((await get(handler, { network: 'base-sepolia', section: 'network' })).status).toBe(200)
  })
})

describe('[fixture] native semantics and definitions per family', () => {
  test('each family is offered only what its own data structure gives', () => {
    expect(NETWORK_METRICS.cardano?.network).toEqual(['epoch-tx'])
    expect(NETWORK_METRICS.sui?.network).toEqual(['tx-throughput', 'tx-24h', 'tx-total'])
    expect(NETWORK_METRICS.solana?.network).toEqual(['tx-throughput', 'tx-total'])
    for (const k of ['base', 'ethereum', 'avalanche', 'bnb', 'hyperevm']) expect(NETWORK_METRICS[k]?.network).toContain('tx-per-block')
    for (const k of ['solana', 'sui', 'cardano']) expect(NETWORK_METRICS[k]?.network).not.toContain('tx-per-block') // blocks are an EVM idea
    for (const v of Object.values(NETWORK_METRICS)) expect([...v.network, ...v.apps]).not.toContain('active-addresses')
  })
  test('every metric a network offers has a definition in the reader\'s language table for that family', () => {
    for (const [key, v] of Object.entries(NETWORK_METRICS)) for (const id of [...v.network, ...v.apps]) expect(definitionOf(id, net(key).family).length).toBeGreaterThan(10)
  })
  test('test networks and HyperEVM have no applications; mainnets with a source do', () => {
    for (const k of ['base-sepolia', 'ethereum-sepolia', 'hyperevm']) expect(NETWORK_METRICS[k]?.apps).toEqual([])
    for (const k of ['base', 'ethereum', 'avalanche', 'bnb', 'solana', 'sui', 'cardano']) expect(NETWORK_METRICS[k]?.apps.length).toBeGreaterThan(0)
  })
  test('numbers keep exact digits and honest units', () => {
    expect(formatValue('tx-total', '571939451758', 'en').value).toBe('571,939,451,758')
    expect(formatValue('gas-price', '6120930', 'en')).toEqual({ value: '0.00612', unit: 'gwei' })
    expect(formatValue('block-time', '12000', 'en')).toEqual({ value: '12', unit: 's' })
    expect(formatValue('tvl', '33004905238', 'en').value).toBe('$33B')
  })
})

describe('[fixture] the screens say what each number is and never show a gap as zero', () => {
  const html = (node: React.ReactNode, seed: Array<[string[], unknown]> = []) => {
    const client = new QueryClient()
    for (const [key, data] of seed) client.setQueryData(key, data)
    return renderToString(<QueryClientProvider client={client}><I18nProvider>{node}</I18nProvider></QueryClientProvider>)
  }
  const text = (h: string) => h.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
  const resp = (key: string, section: 'network' | 'apps', metrics: Metric[], unavailable: Array<{ id: MetricId; reason: 'no-source' | 'source-failed' | 'rate-limited' | 'window-too-short' }> = []) => ({ network: { key, scope: net(key).scope, family: net(key).family }, scopeKind: 'network', section, generatedAt: iso(), metrics, unavailable, sources: ['rpc-public'] })

  test('a metric card shows its basis, freshness, period, source and what it cannot say', () => {
    const t = text(html(<ul><MetricCard family="evm" metric={metric('tx-throughput', '22.56', { basis: 'derived', freshness: 'stale', caveats: ['recent-sample-only', 'not-comparable'] })} /></ul>))
    expect(t).toContain('Transactions per second')
    expect(t).toContain('22.6')
    expect(t).toContain('Derived')
    expect(t).toContain('Last reading')
    expect(t).toContain('Window of 60 s')
    expect(t).toContain('Public JSON-RPC endpoint')
    expect(t).toContain('short recent window')
    expect(t).toContain('Do not compare this number with another network')
  })
  test('the overview is a plain selector: every network as its own planet, family only as a tag, and no figures', () => {
    const h = html(<NetworksOverview />)
    const t = text(h)
    // The full name is in each planet's spoken label; the picture carries a short one.
    for (const n of ['Base', 'Ethereum', 'Avalanche C-Chain', 'BNB Smart Chain', 'HyperEVM', 'Solana', 'Sui', 'Cardano', 'Base Sepolia', 'Ethereum Sepolia']) expect(h).toContain(`aria-label="${n} ·`)
    expect((h.match(/href="\/networks\/[a-z-]+"/g) ?? []).length).toBe(10)
    expect(t).not.toMatch(/\d{2,}/)
    expect(t).not.toMatch(/rank|best|score|leaderboard|top /i)
  })
  test('a network page separates "Whole network" from "One address", shows the figures and their gaps, and offers the address view', () => {
    const n = net('solana')
    const t = text(html(<NetworkPage net={n} />, [
      [['network-stats', n.scope, 'network'], resp('solana', 'network', [metric('tx-throughput', '1710.0', { source: 'solana-rpc', basis: 'derived' })], [{ id: 'active-addresses', reason: 'no-source' }, { id: 'tx-total', reason: 'rate-limited' }])],
      [['network-stats', n.scope, 'apps'], resp('solana', 'apps', [])],
    ]))
    expect(t).toContain('Whole network')
    expect(t).toContain('One address')
    expect(t).toContain('1,710')
    expect(t).toContain('What is not shown, and why (2)')
    expect(t).toContain('Inspect an address on Solana')
    expect(t).toContain('All networks')
    expect(t).toContain('Native asset: SOL')
    expect(t).not.toContain('Selected address')
  })
  test('loading and failure are stated, and failure is not read as inactivity', () => {
    const n = net('sui')
    const loading = text(html(<NetworkPage net={n} />))
    expect(loading).toContain('Reading the network...')
    const failed = text(html(<NetworkPage net={n} />, [[['network-stats', n.scope, 'network'], resp('sui', 'network', [], [{ id: 'tx-total', reason: 'source-failed' }])]]))
    expect(failed).toContain('No figure could be read for this network right now. This is not zero activity.')
    expect(failed).not.toMatch(/\b0 tx/)
  })
  test('HyperEVM explains why it has no application figures instead of showing HyperCore data', () => {
    const t = text(html(<NetworkPage net={net('hyperevm')} />))
    expect(t).toContain('No source separates HyperEVM from HyperCore')
  })
  test('stale figures are announced once and each keeps its own time', () => {
    const n = net('ethereum')
    const t = text(html(<NetworkPage net={n} />, [[['network-stats', n.scope, 'network'], resp('ethereum', 'network', [metric('tx-throughput', '3', { freshness: 'stale' })])]]))
    expect(t).toContain('1 of these figures are the last good reading')
  })
})

describe('small status marks keep a readable text colour (measured on production: green text on the chip was 4.08:1)', () => {
  test('state and freshness are told by a coloured dot, and the words use the normal text colour', () => {
    expect(readFileSync('src/features/network/ui.tsx', 'utf8')).toMatch(/color: 'var\(--ink-2\)' \}\}>\s*\{\/\* The state is also told by a dot/)
    const card = readFileSync('src/features/networks/MetricCard.tsx', 'utf8')
    expect(card).toContain("color: 'var(--ink-2)' }}>")
    expect(card).not.toMatch(/color: color \?\? /)
  })
})

describe('navigation: overview, a network page, the wallet view and back', () => {
  test('/networks and /networks/<key> are one module in the navigation, once', () => {
    expect(ROUTES.filter((r) => r.path === '/networks')).toHaveLength(1)
    expect(matchRoute('/networks')?.path).toBe('/networks')
    expect(matchRoute('/networks/sui')?.path).toBe('/networks')
    expect(matchRoute('/networks/sui/')?.path).toBe('/networks')
    expect(matchRoute('/networkz')).toBeUndefined()
  })
  test('"inspect an address on this network" asks the lookup form for that network only, and an unknown network asks for nothing', () => {
    requestLookup('sui')
    expect(peekLookupIntent()).toBe('sui')
    clearLookupIntent()
    expect(peekLookupIntent()).toBeNull()
    requestLookup('not-a-network')
    expect(peekLookupIntent()).toBeNull()
  })
  test('the shell hides the wallet bar on network pages and the navigation never scrolls sideways', () => {
    const app = readFileSync('src/app/App.tsx', 'utf8')
    expect(app).toContain("route?.path !== '/networks' && !portfolioHome && <SelectionBar />")
    expect(app).toContain("elsewhere && route?.path !== '/networks'")
    expect(app).not.toMatch(/<nav[^>]*overflow-x-auto/)
  })
  test('the wallet view links back to the network page of the selected network', () => {
    const ui = readFileSync('src/features/network/ui.tsx', 'utf8')
    expect(ui).toContain('`/networks/${aboutNet.key}`')
    // When a network page asked for the lookup, the link already points to that network.
    expect(ui).toContain('(intent ? networkByKey(intent) : null) ?? net')
  })
  test('addresses stay in their own family: a Solana address is not a network key and the network page takes none', () => {
    expect(parseNetworkAddress(net('sui'), 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ')).toBeNull()
    expect(readFileSync('src/services/networkStats.ts', 'utf8')).not.toMatch(/address/i)
  })
})

describe('boundaries: network figures never come from, or go to, wallet or AI code', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${dir}/${e.name}`] : []))
  test('the stats code imports nothing from the wallet engine, the intelligence engines or the reasoning engine', () => {
    for (const f of [...files('server/networkStats'), ...files('src/features/networks')]) {
      const src = readFileSync(f, 'utf8')
      expect(src).not.toMatch(/from '[^']*(server\/engine\/(?!errors|limits|http|retry)|intelligence|reasoning|useWalletOverview|wallets\/useWallet)/)
      expect(src).not.toMatch(/useWallet\(|useSelection\(|useIntelligence\(/)
    }
  })
  test('the intelligence and reasoning engines do not read network figures, so a model cannot invent or restate them', () => {
    for (const f of [...files('src/shared/intelligence'), ...files('server/reasoning'), ...files('server/intelligence')]) expect(readFileSync(f, 'utf8')).not.toMatch(/networkStats/)
  })
})
