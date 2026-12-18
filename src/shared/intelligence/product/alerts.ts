import type { Finding } from '../interpretation/types.js'
import type { WalletKnowledge } from '../knowledge/types.js'
import type { AlertKind, AlertView } from './types.js'
import { lastActivityAt } from './util.js'

/**
 * Alerts are NOT a new analysis. They are findings of the Interpretation Engine that deserve attention, restated with their
 * life cycle. One finding gives one alert, with an id that never changes; so there are no duplicates, and a finding seen again is
 * the same alert, not a new one.
 *
 * Which findings: unusual activity (an outsized value, a cluster of failures) and a change in behaviour. Volume and timing
 * (a burst, a busy day) are context: many legitimate operations are prepared together and sent one by one, so they never
 * raise an alert on their own.
 * What is not an alert: a transaction that failed, a new contract, an approval. Nothing in the engines establishes that those
 * "deserve attention", and a new kind of interaction is not detected yet, so no such alert is made up.
 *
 * Life cycle, measured in revisions of the knowledge (a revision only moves when conclusions change):
 *  - first-analysis: seen in the very first revision. There is nothing earlier to compare with, so it is not called "new".
 *  - new: first seen in the latest revision, which is not the first.
 *  - known: seen before and still reproduced.
 *  - resolved: an earlier revision produced it and the latest does not (kept in the retired list of the knowledge).
 * Limit: this memory lives with the server instance. When it restarts, the history of resolved alerts starts again.
 */

const KIND: Record<string, AlertKind> = {
  'outsized-native-value': 'unusual-activity',
  'failure-cluster': 'unusual-activity',
  'behavior-change': 'change-in-behavior',
}

export const alertKindOf = (type: string): AlertKind | null => KIND[type] ?? null

export function alertIdFor(findingId: string): string {
  return `alert:${findingId}`
}

function stateOf(k: WalletKnowledge, firstSeen: number): AlertView['state'] {
  if (firstSeen === k.revision) return k.revision === 1 ? 'first-analysis' : 'new'
  return 'known'
}

export function deriveAlerts(k: WalletKnowledge): AlertView[] {
  // A sample too small to look for patterns produces no findings of these kinds; if one ever did, it would be speculation.
  if (k.sample.level === 'insufficient') return []
  const out: AlertView[] = []
  for (const record of Object.values(k.findings)) {
    const f: Finding = record.finding
    const kind = alertKindOf(f.type)
    if (!kind) continue
    out.push({
      id: alertIdFor(f.id),
      findingId: f.id,
      type: f.type,
      kind,
      state: stateOf(k, record.firstSeenRevision),
      epistemic: f.epistemic,
      level: f.confidence?.level ?? null,
      firstSeenRevision: record.firstSeenRevision,
      lastSeenRevision: record.lastSeenRevision,
      resolvedAtRevision: null,
      observedAt: lastActivityAt(k, f.records),
      attributes: f.attributes,
      records: f.records,
      limitations: f.limitations,
      missing: f.missing,
    })
  }
  for (const r of k.retired) {
    const kind = alertKindOf(r.type)
    if (!kind || k.findings[r.id]) continue
    out.push({ id: alertIdFor(r.id), findingId: r.id, type: r.type, kind, state: 'resolved', epistemic: r.epistemic, level: null, firstSeenRevision: 0, lastSeenRevision: r.retiredAtRevision - 1, resolvedAtRevision: r.retiredAtRevision, observedAt: null, attributes: {}, records: [], limitations: ['This finding is no longer produced by the latest analysis. Its details are not kept.'], missing: [] })
  }
  const rank = { new: 0, 'first-analysis': 1, known: 2, resolved: 3 } as const
  return out.sort((a, b) => rank[a.state] - rank[b.state] || (b.observedAt ?? '').localeCompare(a.observedAt ?? '') || (a.id < b.id ? -1 : 1))
}
