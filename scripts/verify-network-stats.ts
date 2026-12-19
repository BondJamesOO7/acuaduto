/**
 * Reads the network-wide figures of every network from the real public sources (read only, no keys) and prints, per network and
 * section, which metrics were obtained and which were not and why. Run it with `bun run scripts/verify-network-stats.ts`.
 * It proves that a source answers; the unit tests only prove how answers are read.
 */
import { NETWORKS } from '../src/shared/networks'
import { createNetworkStatsService } from '../server/networkStats/service'

const service = createNetworkStatsService({ deps: { timeoutMs: 12_000 } })
for (const n of NETWORKS) {
  if (n.state !== 'active' && n.state !== 'limited') continue
  for (const section of ['network', 'apps'] as const) {
    const t = Date.now()
    const r = await service.read(n, section)
    const got = r.metrics.map((m) => `${m.id}=${m.value}${m.series ? `[${m.series.length}]` : ''}${m.items ? `{${m.items.length}}` : ''} (${m.basis}, ${m.freshness})`).join('; ')
    const missing = r.unavailable.map((u) => `${u.id}: ${u.reason}`).join('; ')
    console.log(`${n.key.padEnd(17)}${section.padEnd(8)}${String(Date.now() - t).padStart(5)} ms  ${got || '-'}${missing ? `\n${' '.repeat(30)}not shown: ${missing}` : ''}`)
    await new Promise((resolve) => setTimeout(resolve, 1200))
  }
}
