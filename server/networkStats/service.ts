import { EngineError } from '../engine/errors.js'
import type { ReaderDeps } from '../networks/common.js'
import { ALWAYS_UNAVAILABLE, NETWORK_METRICS, type Metric, type MetricId, type NetworkStatsResponse, type SourceId, type StatsSection, type UnavailableMetric } from '../../src/shared/networkStats.js'
import type { NetworkDef } from '../../src/shared/networks.js'
import { blockscoutStats, cardanoStats, evmSample, llamaApps, solanaStats, suiStats, type Ctx, type Task } from './adapters.js'

export interface StatsServiceOptions {
  deps?: ReaderDeps
  now?: () => number
  /** How long a reading is reused. Live samples (default 45 s) and application totals (default 15 min). */
  ttlMs?: { network: number; apps: number }
  /** How long the last good reading of a metric is still shown, marked stale, when its source fails (default 6 h). */
  staleMs?: number
  tasksFor?: (net: NetworkDef, section: StatsSection, ctx: Ctx) => Task[]
}

export function tasksFor(net: NetworkDef, section: StatsSection, ctx: Ctx): Task[] {
  const tasks: Array<Task | null> = []
  if (section === 'apps') tasks.push(llamaApps(net, ctx))
  else
    switch (net.family) {
      case 'evm':
        tasks.push(evmSample(net, ctx), blockscoutStats(net, ctx))
        break
      case 'solana':
        tasks.push(solanaStats(ctx))
        break
      case 'sui':
        tasks.push(suiStats(ctx))
        break
      case 'cardano':
        tasks.push(cardanoStats(ctx))
        break
    }
  return tasks.filter((t): t is Task => t !== null)
}

/**
 * Network-wide readings. Keyed by the network alone: there is no address anywhere in this path, so a selected wallet can neither
 * change nor fill a network metric. Each source is read on its own; one that fails leaves its metrics stale (the last good reading,
 * with its own time) or unavailable (with the reason), never zero, and never replaced by anything from another network.
 */
export function createNetworkStatsService(options: StatsServiceOptions = {}) {
  const now = options.now ?? Date.now
  const ttl = options.ttlMs ?? { network: 45_000, apps: 15 * 60_000 }
  const staleMs = options.staleMs ?? 6 * 3_600_000
  const deps: ReaderDeps = options.deps ?? { timeoutMs: 9000 }
  const taskList = options.tasksFor ?? tasksFor
  const cache = new Map<string, { at: number; ttl: number; value: NetworkStatsResponse }>()
  const lastGood = new Map<string, Metric>()
  const inflight = new Map<string, Promise<NetworkStatsResponse>>()

  async function compute(net: NetworkDef, section: StatsSection): Promise<NetworkStatsResponse> {
    const ctx: Ctx = { deps, now }
    const tasks = taskList(net, section, ctx)
    const settled = await Promise.allSettled(tasks.map((t) => t.run()))
    const metrics: Metric[] = []
    const unavailable: UnavailableMetric[] = []
    const covered = new Set<MetricId>()
    settled.forEach((r, i) => {
      const task = tasks[i]
      if (!task) return
      if (r.status === 'fulfilled') {
        for (const m of r.value.metrics) {
          metrics.push(m)
          covered.add(m.id)
          lastGood.set(`${net.scope}|${m.id}`, m)
        }
        for (const u of r.value.unavailable) {
          unavailable.push(u)
          covered.add(u.id)
        }
        // Expected metrics the source did not return at all fall back below.
        for (const id of task.ids) {
          if (covered.has(id)) continue
          unavailable.push({ id, reason: 'source-failed' })
          covered.add(id)
        }
        return
      }
      const limited = r.reason instanceof EngineError && r.reason.code === 'provider_rate_limited'
      for (const id of task.ids) {
        covered.add(id)
        const kept = lastGood.get(`${net.scope}|${id}`)
        if (kept && now() - Date.parse(kept.retrievedAt) <= staleMs) metrics.push({ ...kept, freshness: 'stale' })
        else unavailable.push({ id, reason: limited ? 'rate-limited' : 'source-failed' })
      }
    })
    // What the network has no source for is said so, once, and is not mixed up with a failure.
    const offered = NETWORK_METRICS[net.key]?.[section] ?? []
    for (const id of offered) if (!covered.has(id)) unavailable.push({ id, reason: 'no-source' })
    if (section === 'network') for (const id of ALWAYS_UNAVAILABLE) unavailable.push({ id, reason: 'no-source' })
    const sources = [...new Set(metrics.map((m) => m.source))] as SourceId[]
    return { network: { key: net.key, scope: net.scope, family: net.family }, scopeKind: 'network', section, generatedAt: new Date(now()).toISOString(), metrics, unavailable, sources }
  }

  return {
    async read(net: NetworkDef, section: StatsSection): Promise<NetworkStatsResponse> {
      const key = `${net.scope}|${section}`
      const hit = cache.get(key)
      if (hit && now() - hit.at < hit.ttl) return hit.value
      const running = inflight.get(key)
      if (running) return running
      const job = compute(net, section)
        .then((value) => {
          // A reading with a gap is kept briefly, so a failing source is not called again by every visitor.
          const gap = value.unavailable.some((u) => u.reason === 'source-failed' || u.reason === 'rate-limited') || value.metrics.some((m) => m.freshness === 'stale')
          cache.set(key, { at: now(), ttl: gap ? 10_000 : ttl[section], value })
          return value
        })
        .finally(() => inflight.delete(key))
      inflight.set(key, job)
      return job
    },
  }
}
export type NetworkStatsService = ReturnType<typeof createNetworkStatsService>
