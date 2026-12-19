import { describe, expect, test } from 'bun:test'
import { blockscoutStats, cardanoStats, evmSample, llamaApps, solanaStats, suiStats, type Ctx } from '../../server/networkStats/adapters'
import { networkByKey, type NetworkDef } from '../../src/shared/networks'
import type { Metric } from '../../src/shared/networkStats'
import { NO_WAIT, fakeFetch, type Route } from '../networks/fakes'

// FIXTURES: provider-shaped answers written by hand, to prove how answers are READ. That a network really answers is checked by scripts/verify-networks.ts and in production.
const net = (key: string) => networkByKey(key) as NetworkDef
const NOW = Date.parse('2026-12-19T18:00:00.000Z')
const ctx = (routes: Route[]) => {
  const f = fakeFetch(routes)
  const c: Ctx = { deps: { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT }, now: () => NOW, paceMs: 0 }
  return { f, c }
}
const isBatch = (b: unknown) => Array.isArray(b)
const head = (n: number): Route => ({ match: (_u, b) => !isBatch(b) && (b as { method?: string }).method === 'eth_blockNumber', reply: { jsonrpc: '2.0', id: 'head', result: `0x${n.toString(16)}` } })
const hex = (n: number) => `0x${n.toString(16)}`
/** A batch answer where block i has tx(i) transactions and the timestamp ts(i). A block may be missing on the first ask. */
function blocksRoute(options: { tx: (n: number) => number; ts: (n: number) => number; missingFirst?: (n: number) => boolean }): Route {
  let asked = 0
  return {
    match: (_u, b) => isBatch(b),
    reply: (_u: URL, b: unknown) => {
      asked++
      return (b as Array<{ id: number | string; params?: [string] }>).map((r) => {
        if (r.id === 'gas') return { jsonrpc: '2.0', id: 'gas', result: hex(7_000_000_000) }
        const n = Number(r.id)
        if (asked === 1 && options.missingFirst?.(n)) return { jsonrpc: '2.0', id: r.id, result: null }
        return { jsonrpc: '2.0', id: r.id, result: { number: hex(n), timestamp: hex(options.ts(n)), transactions: Array.from({ length: options.tx(n) }, () => '0x') } }
      })
    },
  }
}
const byId = (r: { metrics: Metric[] }, id: string): Metric => r.metrics.find((m) => m.id === id) as Metric

describe('[fixture] EVM: rates come from a run of consecutive blocks, with the window they really cover', () => {
  const T0 = Date.parse('2026-12-19T17:59:00Z') / 1000
  test('throughput, per-block and block time are derived exactly, with source, window and sample size', async () => {
    const { c } = ctx([head(1000), blocksRoute({ tx: () => 10, ts: (n) => T0 + (n - 970) * 2 })])
    const out = await (evmSample(net('ethereum'), c) as NonNullable<ReturnType<typeof evmSample>>).run()
    // 30 blocks, 2 s apart: 58 s from the oldest to the newest. The newest 29 blocks carry 290 transactions.
    expect(byId(out, 'tx-throughput')).toMatchObject({ value: '5.00', basis: 'derived', source: 'rpc-public', scope: 'network', freshness: 'current', coverage: { kind: 'sample', samples: 30 }, period: { kind: 'window', seconds: 58, complete: true } })
    expect(byId(out, 'tx-per-block').value).toBe('10.0')
    expect(byId(out, 'block-time').value).toBe('2000')
    expect(byId(out, 'gas-price')).toMatchObject({ value: '7000000000', basis: 'observed' })
    expect(byId(out, 'tx-throughput').retrievedAt).toBe(new Date(NOW).toISOString())
    expect(byId(out, 'tx-throughput').caveats).toContain('recent-sample-only')
  })
  test('blocks a node did not return are asked again; if they still miss, only the longest consecutive run is used and says how long it is', async () => {
    const { c } = ctx([head(1000), blocksRoute({ tx: () => 4, ts: (n) => T0 + (n - 970) * 3, missingFirst: (n) => n % 7 === 0 })])
    const out = await (evmSample(net('ethereum'), c) as NonNullable<ReturnType<typeof evmSample>>).run()
    expect(byId(out, 'tx-per-block').coverage.samples).toBe(30) // all came back on the second ask
    const { c: c2 } = ctx([head(1000), { match: (_u: URL, b: unknown) => isBatch(b), reply: (_u: URL, b: unknown) => (b as Array<{ id: number | string }>).map((r) => (r.id === 'gas' ? { jsonrpc: '2.0', id: 'gas', result: '0x1' } : Number(r.id) % 15 === 0 ? { jsonrpc: '2.0', id: r.id, result: null } : { jsonrpc: '2.0', id: r.id, result: { number: hex(Number(r.id)), timestamp: hex(T0 + (Number(r.id) - 970) * 3), transactions: ['0x'] } })) }])
    const out2 = await (evmSample(net('ethereum'), c2) as NonNullable<ReturnType<typeof evmSample>>).run()
    expect(byId(out2, 'tx-per-block').coverage.samples).toBeLessThan(30)
    expect(byId(out2, 'tx-per-block').coverage.samples).toBeGreaterThanOrEqual(10)
  })
  test('a window shorter than the clock can measure gives no rate, and says why, instead of a rounded number', async () => {
    const { c } = ctx([head(1000), blocksRoute({ tx: () => 20, ts: () => T0 })])
    const out = await (evmSample(net('ethereum'), c) as NonNullable<ReturnType<typeof evmSample>>).run()
    expect(out.unavailable.map((u) => `${u.id}:${u.reason}`).sort()).toEqual(['block-time:window-too-short', 'tx-throughput:window-too-short'])
    expect(byId(out, 'tx-per-block').value).toBe('20.0')
  })
  test('too few blocks is a failure, never a made-up sample', async () => {
    const { c } = ctx([head(1000), { match: (_u, b) => isBatch(b), reply: (_u: URL, b: unknown) => (b as Array<{ id: number | string }>).map((r) => ({ jsonrpc: '2.0', id: r.id, result: null })) }])
    let failed = false
    try {
      await (evmSample(net('ethereum'), c) as NonNullable<ReturnType<typeof evmSample>>).run()
    } catch {
      failed = true
    }
    expect(failed).toBe(true)
  })
  test('networks without a public RPC task (Base Sepolia) get none; endpoints are fixed by the code', () => {
    expect(evmSample(net('base-sepolia'), ctx([]).c)).toBeNull()
    expect(evmSample(net('solana'), ctx([]).c)).toBeNull()
  })
})

describe('[fixture] Blockscout: daily series, the unfinished day is marked, counters stay the source\'s', () => {
  const routes: Route[] = [
    { match: (u) => u.pathname === '/api/v2/stats', reply: { total_transactions: '3928174783', network_utilization_percentage: 47.34 } },
    { match: (u) => u.pathname.endsWith('/lines/newTxns'), reply: { chart: [{ date: '2026-12-17', value: '1868894' }, { date: '2026-12-18', value: '1982353' }, { date: '2026-12-19', value: '1293962', is_approximate: true }] } },
    { match: (u) => u.pathname.endsWith('/lines/activeAccounts'), reply: { chart: [{ date: '2026-12-17', value: '499775' }, { date: '2026-12-18', value: '521106' }, { date: '2026-12-19', value: '91454', is_approximate: true }] } },
  ]
  test('the headline day is the last COMPLETE day, today is in the series as partial, and nothing is called unique users', async () => {
    const out = await (blockscoutStats(net('ethereum'), ctx(routes).c) as NonNullable<ReturnType<typeof blockscoutStats>>).run()
    const daily = byId(out, 'tx-daily')
    expect(daily.value).toBe('1982353')
    expect(daily.series?.[(daily.series?.length ?? 1) - 1]).toMatchObject({ value: '1293962', partial: true })
    expect(daily.series?.slice(0, 2).every((p) => !p.partial)).toBe(true)
    expect(daily.period).toMatchObject({ kind: 'day', complete: true })
    expect(byId(out, 'tx-total')).toMatchObject({ value: '3928174783', basis: 'observed' })
    const active = byId(out, 'active-accounts-daily')
    for (const c of ['not-unique-users', 'definition-is-the-sources', 'not-comparable'] as const) expect(active.caveats).toContain(c)
    expect(out.unavailable).toEqual([])
  })
  test('a source that fails for one chart leaves that metric unavailable, the others stand', async () => {
    const out = await (blockscoutStats(net('ethereum'), ctx([...routes.slice(0, 2), { match: (u) => u.pathname.endsWith('/lines/activeAccounts'), reply: {}, status: 429 }]).c) as NonNullable<ReturnType<typeof blockscoutStats>>).run()
    expect(out.unavailable).toEqual([{ id: 'active-accounts-daily', reason: 'rate-limited' }])
    expect(out.metrics.map((m) => m.id)).toContain('tx-daily')
  })
  test('only the networks with a Blockscout instance have one', () => {
    expect(blockscoutStats(net('base'), ctx([]).c)).toBeNull()
    expect(blockscoutStats(net('solana'), ctx([]).c)).toBeNull()
  })
})

describe('[fixture] Solana, Sui and Cardano keep their own semantics', () => {
  test('Solana: non-vote transactions over the seconds the samples cover; the cumulative counter says votes are in it', async () => {
    const samples = Array.from({ length: 60 }, () => ({ numNonVoteTransactions: 100_000, numSlots: 150, numTransactions: 100_000, samplePeriodSecs: 60, slot: 1 }))
    const { c } = ctx([{ match: (_u, b) => (b as { method?: string }).method === 'getRecentPerformanceSamples', reply: { jsonrpc: '2.0', id: 1, result: samples } }, { match: (_u, b) => (b as { method?: string }).method === 'getTransactionCount', reply: { jsonrpc: '2.0', id: 1, result: 571939451758 } }])
    const out = await solanaStats(c).run()
    expect(byId(out, 'tx-throughput')).toMatchObject({ value: '1666.7', basis: 'derived', source: 'solana-rpc', period: { kind: 'window', seconds: 3600 }, coverage: { samples: 60 } })
    expect(byId(out, 'tx-throughput').caveats).toContain('votes-excluded')
    expect(byId(out, 'tx-total')).toMatchObject({ value: '571939451758', basis: 'observed' })
    expect(byId(out, 'tx-total').caveats).toContain('votes-included')
  })
  test('Solana: when the samples fail the counter still shows, and the missing rate is a reason, not a zero', async () => {
    const { c } = ctx([{ match: (_u, b) => (b as { method?: string }).method === 'getRecentPerformanceSamples', reply: {}, status: 429 }, { match: (_u, b) => (b as { method?: string }).method === 'getTransactionCount', reply: { jsonrpc: '2.0', id: 1, result: 5 } }])
    const out = await solanaStats(c).run()
    expect(out.unavailable).toEqual([{ id: 'tx-throughput', reason: 'rate-limited' }])
    expect(out.metrics.map((m) => m.id)).toEqual(['tx-total'])
  })
  test('Sui: rates come from the network\'s own running total between two checkpoints; the window is the one really measured', async () => {
    const at = (s: number) => new Date(NOW - s * 1000).toISOString()
    const answers: Record<string, { sequenceNumber: number; timestamp: string; networkTotalTransactions: number }> = {
      head: { sequenceNumber: 1_000_000, timestamp: at(0), networkTotalTransactions: 10_000_000 },
      '980000': { sequenceNumber: 980_000, timestamp: at(4800), networkTotalTransactions: 9_400_000 },
      '640000': { sequenceNumber: 640_000, timestamp: at(86_400), networkTotalTransactions: 5_000_000 },
    }
    const { c } = ctx([{ match: () => true, reply: (_u: URL, b: unknown) => { const q = (b as { query: string }).query; const m = q.match(/sequenceNumber: (\d+)/); return { data: { checkpoint: answers[m ? m[1] : 'head'] } } } }])
    const out = await suiStats(c).run()
    expect(byId(out, 'tx-throughput')).toMatchObject({ value: '125.0', basis: 'derived', source: 'sui-graphql', period: { kind: 'window', seconds: 4800 } })
    expect(byId(out, 'tx-24h')).toMatchObject({ value: '5000000', period: { seconds: 86_400 } })
    expect(byId(out, 'tx-total').value).toBe('10000000')
  })
  test('Sui: if the older checkpoint cannot be read, the metric is unavailable instead of being extrapolated', async () => {
    const head = { sequenceNumber: 1_000_000, timestamp: new Date(NOW).toISOString(), networkTotalTransactions: 10_000_000 }
    const { c } = ctx([{ match: (_u, b) => /sequenceNumber: \d+/.test((b as { query: string }).query), reply: { data: { checkpoint: null } } }, { match: () => true, reply: { data: { checkpoint: head } } }])
    const out = await suiStats(c).run()
    expect(out.unavailable.map((u) => u.id).sort()).toEqual(['tx-24h', 'tx-throughput'])
    expect(out.metrics.map((m) => m.id)).toEqual(['tx-total'])
  })
  test('Cardano: per epoch, the running epoch is partial and is never the headline', async () => {
    const epoch = (n: number, tx: number) => ({ epoch_no: n, tx_count: tx, start_time: 1_796_000_000 + n * 432_000, end_time: 1_796_432_000 + n * 432_000 })
    const { c } = ctx([{ match: (u) => u.pathname.endsWith('/tip'), reply: [{ epoch_no: 674 }] }, { match: (u) => u.pathname.endsWith('/epoch_info'), reply: [epoch(674, 88649), epoch(673, 138729), epoch(672, 124249), epoch(671, 184856)] }])
    const out = await cardanoStats(c).run()
    const m = byId(out, 'epoch-tx')
    expect(m.value).toBe('138729')
    expect(m.period).toMatchObject({ kind: 'epoch', complete: true })
    expect(m.series?.map((p) => p.partial)).toEqual([false, false, false, true])
    expect(m.series?.[(m.series?.length ?? 1) - 1]?.value).toBe('88649')
    expect(m.caveats).toContain('current-period-incomplete')
  })
})

describe('[fixture] applications come from DefiLlama, labelled as theirs, and never for HyperEVM', () => {
  const routes: Route[] = [
    { match: (u) => u.pathname === '/v2/chains', reply: [{ name: 'Base', tvl: 3_980_454_796.3 }, { name: 'Hyperliquid L1', tvl: 2e9 }] },
    { match: (u) => u.pathname.startsWith('/overview/dexs/Base'), reply: { total24h: 944_573_233, protocols: [{ name: 'A', total24h: 5, category: 'Dexs' }, { name: 'B', total24h: 500, category: 'Dexs' }, { name: 'C', total24h: 50 }, { name: 'D', total24h: 0 }] } },
  ]
  test('chain value locked and exchange volume with the top names as reported, sorted by volume, zero volumes left out', async () => {
    const out = await (llamaApps(net('base'), ctx(routes).c) as NonNullable<ReturnType<typeof llamaApps>>).run()
    expect(byId(out, 'tvl')).toMatchObject({ value: '3980454796', source: 'defillama', basis: 'observed' })
    for (const c of ['third-party-labels', 'tvl-is-not-usage'] as const) expect(byId(out, 'tvl').caveats).toContain(c)
    expect(byId(out, 'dex-volume-24h').items?.map((i) => i.name)).toEqual(['B', 'C', 'A'])
  })
  test('a chain the source does not list is unavailable, not zero', async () => {
    const out = await (llamaApps(net('base'), ctx([{ match: (u) => u.pathname === '/v2/chains', reply: [] }, ...routes.slice(1)]).c) as NonNullable<ReturnType<typeof llamaApps>>).run()
    expect(out.unavailable).toEqual([{ id: 'tvl', reason: 'source-failed' }])
  })
  test('HyperEVM and the test networks have no applications task: their "Hyperliquid L1" would mix HyperEVM with HyperCore', () => {
    expect(llamaApps(net('hyperevm'), ctx([]).c)).toBeNull()
    expect(llamaApps(net('ethereum-sepolia'), ctx([]).c)).toBeNull()
    expect(llamaApps(net('base-sepolia'), ctx([]).c)).toBeNull()
  })
})
