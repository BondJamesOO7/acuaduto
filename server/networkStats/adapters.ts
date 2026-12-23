import { EngineError } from '../engine/errors.js'
import { Caller, bad, isRecord, rawAmount, str, type ReaderDeps } from '../networks/common.js'
import type { Metric, MetricId, SeriesPoint, UnavailableMetric } from '../../src/shared/networkStats.js'
import type { NetworkDef } from '../../src/shared/networks.js'

/** What one source returned: the metrics it could build and the ones it could not, with why. */
export interface Gathered {
  metrics: Metric[]
  unavailable: UnavailableMetric[]
}
export interface Task {
  /** The metrics this source is expected to give. If it fails, these are the ones that become stale or unavailable. */
  ids: MetricId[]
  run: () => Promise<Gathered>
}
export interface Ctx {
  deps: ReaderDeps
  now: () => number
  /** Pause between two calls to a public RPC node, which throttles bursts. Default 900 ms. */
  paceMs?: number
}

const iso = (ms: number): string => new Date(ms).toISOString()
const none: Gathered = { metrics: [], unavailable: [] }
const dec = (n: number, digits = 2): string => (Number.isFinite(n) ? n.toFixed(digits) : '0')

/** Fixed public endpoints. They are chosen here, never by a request. */
const RPC: Record<string, { url: string; blocks: number }> = {
  base: { url: 'https://mainnet.base.org', blocks: 60 },
  ethereum: { url: 'https://ethereum-rpc.publicnode.com', blocks: 30 },
  'ethereum-sepolia': { url: 'https://ethereum-sepolia-rpc.publicnode.com', blocks: 30 },
  avalanche: { url: 'https://api.avax.network/ext/bc/C/rpc', blocks: 40 },
  bnb: { url: 'https://bsc-dataseed.binance.org', blocks: 40 },
  hyperevm: { url: 'https://rpc.hyperliquid.xyz/evm', blocks: 10 },
}
const BLOCKSCOUT: Record<string, string> = { ethereum: 'eth.blockscout.com', 'ethereum-sepolia': 'eth-sepolia.blockscout.com', 'base-sepolia': 'base-sepolia.blockscout.com' }
const LLAMA_CHAIN: Record<string, string> = { ton: 'TON', tron: 'Tron', near: 'Near', arbitrum: 'Arbitrum', polygon: 'Polygon', base: 'Base', ethereum: 'Ethereum', avalanche: 'Avalanche', bnb: 'BSC', solana: 'Solana', sui: 'Sui', cardano: 'Cardano' }

export const statsHosts = (): string[] => [
  ...new Set([...Object.values(RPC).map((r) => new URL(r.url).hostname), ...Object.values(BLOCKSCOUT), 'api.mainnet-beta.solana.com', 'graphql.mainnet.sui.io', 'api.koios.rest', 'api.llama.fi']),
]

function metric(m: Omit<Metric, 'scope' | 'freshness'> & { freshness?: Metric['freshness'] }): Metric {
  const partial = !m.period.complete || m.coverage.kind === 'partial-period'
  return { ...m, scope: 'network', freshness: m.freshness ?? (partial ? 'partial' : 'current') }
}

// ---------------------------------------------------------------------------------------------------------------- EVM

/** A recent sample of blocks over the chain's own JSON-RPC: blocks, transactions per block, time between blocks, gas price. */
export function evmSample(net: NetworkDef, ctx: Ctx): Task | null {
  const cfg = RPC[net.key]
  if (!cfg) return null
  const caller = new Caller([new URL(cfg.url).hostname], ctx.deps, { concurrency: 1, minGapMs: ctx.paceMs ?? 900 })
  return {
    ids: ['tx-throughput', 'tx-per-block', 'block-time', 'gas-price'],
    run: async () => {
      const head = await caller.call(new URL(cfg.url), { jsonrpc: '2.0', id: 'head', method: 'eth_blockNumber', params: [] })
      const headNumber = isRecord(head) && typeof head.result === 'string' && /^0x[0-9a-f]{1,16}$/i.test(head.result) ? Number(BigInt(head.result)) : null
      if (headNumber === null || headNumber < cfg.blocks) throw bad()
      const wanted = Array.from({ length: cfg.blocks }, (_, i) => headNumber - i)
      const got = new Map<number, { n: number; ts: number; tx: number }>()
      let gas: string | null = null
      // Public endpoints sit behind several nodes that do not all hold the newest blocks yet, so some come back empty. The empty ones are asked again.
      for (let round = 0; round < 3; round++) {
        const missing = wanted.filter((n) => !got.has(n))
        if (missing.length === 0) break
        const batch: unknown[] = missing.map((n) => ({ jsonrpc: '2.0', id: n, method: 'eth_getBlockByNumber', params: [`0x${n.toString(16)}`, false] }))
        if (gas === null) batch.push({ jsonrpc: '2.0', id: 'gas', method: 'eth_gasPrice', params: [] })
        const out = await caller.call(new URL(cfg.url), batch)
        if (!Array.isArray(out)) throw bad()
        for (const r of out) {
          if (!isRecord(r)) continue
          if (r.id === 'gas') {
            gas = typeof r.result === 'string' && /^0x[0-9a-f]{1,32}$/i.test(r.result) ? BigInt(r.result).toString() : null
            continue
          }
          const b = isRecord(r.result) ? r.result : null
          if (!b || typeof b.number !== 'string' || typeof b.timestamp !== 'string' || !Array.isArray(b.transactions)) continue
          const n = Number(BigInt(b.number))
          if (wanted.includes(n)) got.set(n, { n, ts: Number(BigInt(b.timestamp)), tx: b.transactions.length })
        }
      }
      // Only a run of consecutive blocks gives exact rates, so the longest run is used and says how many blocks it holds.
      let best: Array<{ n: number; ts: number; tx: number }> = []
      let run: Array<{ n: number; ts: number; tx: number }> = []
      for (const n of wanted) {
        const b = got.get(n)
        if (b) run.push(b)
        else run = []
        if (run.length > best.length) best = [...run]
      }
      const blocks = best
      if (blocks.length < Math.min(cfg.blocks, 10)) throw bad()
      const newest = blocks[0]
      const oldest = blocks[blocks.length - 1]
      if (!newest || !oldest) throw bad()
      const span = newest.ts - oldest.ts
      const retrievedAt = iso(ctx.now())
      const base = { source: 'rpc-public' as const, retrievedAt, caveats: ['recent-sample-only', 'counts-failed-transactions', 'not-comparable'] as Metric['caveats'] }
      const metrics: Metric[] = []
      const unavailable: UnavailableMetric[] = []
      const totalTx = blocks.reduce((sum, b) => sum + b.tx, 0)
      const coverage = { kind: 'sample' as const, samples: blocks.length }
      metrics.push(metric({ id: 'tx-per-block', value: dec(totalTx / blocks.length, 1), basis: 'derived', period: { kind: 'window', from: iso(oldest.ts * 1000), to: iso(newest.ts * 1000), seconds: span, complete: true }, coverage, ...base }))
      if (span >= 3) {
        // The newest blocks after the oldest one, over the time between the oldest and the newest block.
        const counted = totalTx - oldest.tx
        metrics.push(metric({ id: 'tx-throughput', value: dec(counted / span, 2), basis: 'derived', period: { kind: 'window', from: iso(oldest.ts * 1000), to: iso(newest.ts * 1000), seconds: span, complete: true }, coverage, ...base }))
        metrics.push(metric({ id: 'block-time', value: dec((span * 1000) / (blocks.length - 1), 0), basis: 'derived', period: { kind: 'window', from: iso(oldest.ts * 1000), to: iso(newest.ts * 1000), seconds: span, complete: true }, coverage, ...base }))
      } else {
        // Block timestamps are whole seconds. Over a window this short the rates would be mostly rounding.
        unavailable.push({ id: 'tx-throughput', reason: 'window-too-short' }, { id: 'block-time', reason: 'window-too-short' })
      }
      if (gas !== null) metrics.push(metric({ id: 'gas-price', value: gas, basis: 'observed', period: { kind: 'point', from: null, to: retrievedAt, seconds: null, complete: true }, coverage: { kind: 'complete', samples: null }, source: 'rpc-public', retrievedAt, caveats: [] }))
      else unavailable.push({ id: 'gas-price', reason: 'source-failed' })
      return { metrics, unavailable }
    },
  }
}

/** Daily totals and the source's own counters from a public Blockscout instance (Ethereum, Ethereum Sepolia, Base Sepolia). */
export function blockscoutStats(net: NetworkDef, ctx: Ctx): Task | null {
  const host = BLOCKSCOUT[net.key]
  if (!host) return null
  const caller = new Caller([host], ctx.deps, { concurrency: 2 })
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  return {
    ids: ['tx-total', 'utilization', 'tx-daily', 'active-accounts-daily'],
    run: async () => {
      const retrievedAt = iso(ctx.now())
      const from = day(ctx.now() - 14 * 86_400_000)
      const to = day(ctx.now())
      const lines = async (id: string): Promise<SeriesPoint[]> => {
        const out = await caller.call(new URL(`https://${host}/stats-service/api/v1/lines/${id}?from=${from}&to=${to}&resolution=DAY`))
        const chart = isRecord(out) && Array.isArray(out.chart) ? out.chart : null
        if (!chart) throw bad()
        const points: SeriesPoint[] = []
        for (const p of chart) {
          const date = isRecord(p) ? str(p.date) : null
          const value = isRecord(p) ? rawAmount(p.value) : null
          if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || value === null) continue
          points.push({ from: `${date}T00:00:00.000Z`, to: `${date}T23:59:59.999Z`, value, partial: isRecord(p) && p.is_approximate === true || date === to })
        }
        return points.sort((a, b) => a.from.localeCompare(b.from))
      }
      const [stats, txs, accounts] = await Promise.allSettled([caller.call(new URL(`https://${host}/api/v2/stats`)), lines('newTxns'), lines('activeAccounts')])
      const metrics: Metric[] = []
      const unavailable: UnavailableMetric[] = []
      const fail = (id: MetricId, e: unknown) => unavailable.push({ id, reason: e instanceof EngineError && e.code === 'provider_rate_limited' ? 'rate-limited' : 'source-failed' })
      if (stats.status === 'fulfilled' && isRecord(stats.value)) {
        const total = rawAmount(stats.value.total_transactions)
        const util = typeof stats.value.network_utilization_percentage === 'number' ? stats.value.network_utilization_percentage : null
        if (total !== null) metrics.push(metric({ id: 'tx-total', value: total, basis: 'observed', period: { kind: 'since-genesis', from: null, to: retrievedAt, seconds: null, complete: true }, coverage: { kind: 'complete', samples: null }, source: 'blockscout', retrievedAt, caveats: ['counts-failed-transactions', 'definition-is-the-sources'] }))
        else fail('tx-total', bad())
        if (util !== null) metrics.push(metric({ id: 'utilization', value: dec(util, 1), basis: 'observed', period: { kind: 'point', from: null, to: retrievedAt, seconds: null, complete: true }, coverage: { kind: 'complete', samples: null }, source: 'blockscout', retrievedAt, caveats: ['definition-is-the-sources', 'not-comparable'] }))
        else fail('utilization', bad())
      } else {
        fail('tx-total', stats.status === 'rejected' ? stats.reason : bad())
        fail('utilization', stats.status === 'rejected' ? stats.reason : bad())
      }
      const series = (id: MetricId, r: PromiseSettledResult<SeriesPoint[]>, caveats: Metric['caveats']) => {
        if (r.status !== 'fulfilled' || r.value.length < 2) return fail(id, r.status === 'rejected' ? r.reason : bad())
        const last = r.value[r.value.length - 1]
        if (!last) return fail(id, bad())
        const complete = r.value.filter((p) => !p.partial)
        const latestComplete = complete[complete.length - 1] ?? last
        metrics.push(metric({ id, value: latestComplete.value, basis: 'observed', period: { kind: 'day', from: latestComplete.from, to: latestComplete.to, seconds: 86_400, complete: !latestComplete.partial }, coverage: { kind: 'complete', samples: r.value.length }, source: 'blockscout', retrievedAt, caveats, series: r.value }))
      }
      series('tx-daily', txs, ['counts-failed-transactions', 'current-period-incomplete'])
      series('active-accounts-daily', accounts, ['not-unique-users', 'definition-is-the-sources', 'current-period-incomplete', 'not-comparable'])
      return { metrics, unavailable }
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------- Solana

export function solanaStats(ctx: Ctx): Task {
  const URL_ = new URL('https://api.mainnet-beta.solana.com')
  const caller = new Caller([URL_.hostname], ctx.deps, { concurrency: 2 })
  const rpc = async (method: string, params: unknown[]): Promise<unknown> => {
    const out = await caller.call(URL_, { jsonrpc: '2.0', id: 1, method, params })
    if (!isRecord(out) || out.error !== undefined) throw bad()
    return out.result
  }
  return {
    ids: ['tx-throughput', 'tx-total'],
    run: async () => {
      const [samples, count] = await Promise.allSettled([rpc('getRecentPerformanceSamples', [60]), rpc('getTransactionCount', [])])
      const retrievedAt = iso(ctx.now())
      const metrics: Metric[] = []
      const unavailable: UnavailableMetric[] = []
      const why = (e: unknown): UnavailableMetric['reason'] => (e instanceof EngineError && e.code === 'provider_rate_limited' ? 'rate-limited' : 'source-failed')
      if (samples.status === 'fulfilled' && Array.isArray(samples.value) && samples.value.length >= 10) {
        let tx = 0
        let secs = 0
        for (const s of samples.value) {
          if (!isRecord(s) || typeof s.numNonVoteTransactions !== 'number' || typeof s.samplePeriodSecs !== 'number') throw bad()
          tx += s.numNonVoteTransactions
          secs += s.samplePeriodSecs
        }
        metrics.push(metric({ id: 'tx-throughput', value: dec(tx / secs, 1), basis: 'derived', period: { kind: 'window', from: null, to: retrievedAt, seconds: secs, complete: true }, coverage: { kind: 'sample', samples: samples.value.length }, source: 'solana-rpc', retrievedAt, caveats: ['votes-excluded', 'recent-sample-only', 'counts-failed-transactions', 'not-comparable'] }))
      } else unavailable.push({ id: 'tx-throughput', reason: samples.status === 'rejected' ? why(samples.reason) : 'source-failed' })
      const total = count.status === 'fulfilled' ? rawAmount(count.value) : null
      if (total !== null) metrics.push(metric({ id: 'tx-total', value: total, basis: 'observed', period: { kind: 'since-genesis', from: null, to: retrievedAt, seconds: null, complete: true }, coverage: { kind: 'complete', samples: null }, source: 'solana-rpc', retrievedAt, caveats: ['votes-included', 'counts-failed-transactions', 'not-comparable'] }))
      else unavailable.push({ id: 'tx-total', reason: count.status === 'rejected' ? why(count.reason) : 'source-failed' })
      return { metrics, unavailable }
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------- Sui

export function suiStats(ctx: Ctx): Task {
  const URL_ = new URL('https://graphql.mainnet.sui.io/graphql')
  const caller = new Caller([URL_.hostname], ctx.deps, { concurrency: 2 })
  const checkpoint = async (query: string): Promise<{ seq: number; at: number; total: bigint }> => {
    const out = await caller.call(URL_, { query })
    const c = isRecord(out) && isRecord(out.data) ? out.data.checkpoint : null
    if (!isRecord(c) || typeof c.sequenceNumber !== 'number' || typeof c.timestamp !== 'string' || typeof c.networkTotalTransactions !== 'number') throw bad()
    const at = Date.parse(c.timestamp)
    if (!Number.isFinite(at) || !Number.isSafeInteger(c.networkTotalTransactions)) throw bad()
    return { seq: c.sequenceNumber, at, total: BigInt(c.networkTotalTransactions) }
  }
  const fields = 'sequenceNumber timestamp networkTotalTransactions'
  return {
    ids: ['tx-throughput', 'tx-24h', 'tx-total'],
    run: async () => {
      const head = await checkpoint(`{ checkpoint { ${fields} } }`)
      const retrievedAt = iso(ctx.now())
      const metrics: Metric[] = [metric({ id: 'tx-total', value: head.total.toString(), basis: 'observed', period: { kind: 'since-genesis', from: null, to: iso(head.at), seconds: null, complete: true }, coverage: { kind: 'complete', samples: null }, source: 'sui-graphql', retrievedAt, caveats: ['counts-failed-transactions', 'not-comparable'] })]
      const unavailable: UnavailableMetric[] = []
      // The change of the network's own running total between two checkpoints, over the time between them.
      const delta = async (back: number, id: MetricId, caveats: Metric['caveats']): Promise<number | null> => {
        try {
          const old = await checkpoint(`{ checkpoint(sequenceNumber: ${head.seq - back}) { ${fields} } }`)
          const secs = (head.at - old.at) / 1000
          if (secs <= 0) throw bad()
          const txs = head.total - old.total
          metrics.push(metric({ id, value: id === 'tx-24h' ? txs.toString() : dec(Number(txs) / secs, 1), basis: 'derived', period: { kind: 'window', from: iso(old.at), to: iso(head.at), seconds: Math.round(secs), complete: true }, coverage: { kind: 'complete', samples: head.seq - old.seq }, source: 'sui-graphql', retrievedAt, caveats }))
          return secs
        } catch (e) {
          unavailable.push({ id, reason: e instanceof EngineError && e.code === 'provider_rate_limited' ? 'rate-limited' : 'source-failed' })
          return null
        }
      }
      const shortSecs = await delta(20_000, 'tx-throughput', ['recent-sample-only', 'counts-failed-transactions', 'not-comparable'])
      // About a day back, from the checkpoint rate just measured. The metric reports the window it really covers.
      const rate = shortSecs ? 20_000 / shortSecs : 4
      await delta(Math.round(86_400 * rate), 'tx-24h', ['counts-failed-transactions', 'not-comparable'])
      return { metrics, unavailable }
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------- Cardano

export function cardanoStats(ctx: Ctx): Task {
  const caller = new Caller(['api.koios.rest'], ctx.deps, { concurrency: 2 })
  return {
    ids: ['epoch-tx'],
    run: async () => {
      const [tip, epochs] = await Promise.all([caller.call(new URL('https://api.koios.rest/api/v1/tip')), caller.call(new URL('https://api.koios.rest/api/v1/epoch_info?order=epoch_no.desc&limit=7'))])
      const current = Array.isArray(tip) && isRecord(tip[0]) && typeof tip[0].epoch_no === 'number' ? tip[0].epoch_no : null
      if (current === null || !Array.isArray(epochs)) throw bad()
      const points: Array<SeriesPoint & { epoch: number }> = []
      for (const e of epochs) {
        if (!isRecord(e) || typeof e.epoch_no !== 'number' || typeof e.start_time !== 'number' || typeof e.end_time !== 'number') continue
        const tx = rawAmount(e.tx_count)
        if (tx === null) continue
        points.push({ epoch: e.epoch_no, from: iso(e.start_time * 1000), to: iso(e.end_time * 1000), value: tx, partial: e.epoch_no === current })
      }
      points.sort((a, b) => a.epoch - b.epoch)
      const done = points.filter((p) => !p.partial)
      const last = done[done.length - 1]
      if (!last || points.length < 2) throw bad()
      const retrievedAt = iso(ctx.now())
      return {
        metrics: [
          metric({
            id: 'epoch-tx',
            value: last.value,
            basis: 'observed',
            period: { kind: 'epoch', from: last.from, to: last.to, seconds: Math.round((Date.parse(last.to) - Date.parse(last.from)) / 1000), complete: true },
            coverage: { kind: 'complete', samples: points.length },
            source: 'koios',
            retrievedAt,
            caveats: ['counts-failed-transactions', 'current-period-incomplete', 'not-comparable'],
            series: points.map(({ from, to, value, partial }) => ({ from, to, value, partial })),
          }),
        ],
        unavailable: [],
      }
    },
  }
}

// ---------------------------------------------------------------------------------------------------------------- Applications (DeFiLlama)

/** Chain totals and the busiest exchanges as DeFiLlama reports them. Names are theirs, not Meridian's. HyperEVM is left out: their "Hyperliquid L1" does not separate HyperEVM from HyperCore. */
export function llamaApps(net: NetworkDef, ctx: Ctx): Task | null {
  const chain = LLAMA_CHAIN[net.key]
  if (!chain) return null
  const caller = new Caller(['api.llama.fi'], ctx.deps, { concurrency: 2 })
  return {
    ids: ['tvl', 'dex-volume-24h'],
    run: async () => {
      const retrievedAt = iso(ctx.now())
      const [chains, dexs] = await Promise.allSettled([
        caller.call(new URL('https://api.llama.fi/v2/chains')),
        caller.call(new URL(`https://api.llama.fi/overview/dexs/${chain}?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true`)),
      ])
      const metrics: Metric[] = []
      const unavailable: UnavailableMetric[] = []
      const why = (e: unknown): UnavailableMetric['reason'] => (e instanceof EngineError && e.code === 'provider_rate_limited' ? 'rate-limited' : 'source-failed')
      const list: unknown[] = chains.status === 'fulfilled' && Array.isArray(chains.value) ? (chains.value as unknown[]) : []
      const row: unknown = list.find((c) => isRecord(c) && c.name === chain)
      if (isRecord(row) && typeof row.tvl === 'number' && row.tvl >= 0) metrics.push(metric({ id: 'tvl', value: String(Math.round(row.tvl)), basis: 'observed', period: { kind: 'point', from: null, to: retrievedAt, seconds: null, complete: true }, coverage: { kind: 'complete', samples: null }, source: 'defillama', retrievedAt, caveats: ['third-party-labels', 'tvl-is-not-usage', 'not-comparable'] }))
      else unavailable.push({ id: 'tvl', reason: chains.status === 'rejected' ? why(chains.reason) : 'source-failed' })
      if (dexs.status === 'fulfilled' && isRecord(dexs.value) && typeof dexs.value.total24h === 'number' && Array.isArray(dexs.value.protocols)) {
        const items = dexs.value.protocols
          .flatMap((p) => (isRecord(p) && typeof p.name === 'string' && typeof p.total24h === 'number' && p.total24h > 0 ? [{ name: p.name.slice(0, 60), category: typeof p.category === 'string' ? p.category.slice(0, 40) : null, value: String(Math.round(p.total24h)) }] : []))
          .sort((a, b) => Number(b.value) - Number(a.value))
          .slice(0, 5)
        metrics.push(metric({ id: 'dex-volume-24h', value: String(Math.round(dexs.value.total24h)), basis: 'observed', period: { kind: 'window', from: null, to: retrievedAt, seconds: 86_400, complete: true }, coverage: { kind: 'complete', samples: dexs.value.protocols.length }, source: 'defillama', retrievedAt, caveats: ['third-party-labels', 'not-unique-users', 'not-comparable'], items }))
      } else unavailable.push({ id: 'dex-volume-24h', reason: dexs.status === 'rejected' ? why(dexs.reason) : 'source-failed' })
      return { metrics, unavailable }
    },
  }
}

export { none as EMPTY }
