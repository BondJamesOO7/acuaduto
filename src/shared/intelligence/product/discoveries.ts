import type { Finding } from '../interpretation/types.js'
import type { WalletKnowledge } from '../knowledge/types.js'
import type { DiscoveryKind, DiscoveryView } from './types.js'
import { consolidations, lastActivityAt } from './util.js'

/**
 * A discovery is a finding that is worth exploring: a recurring pattern, a provable relation (an approval whose spender is the
 * contract called next), a possible sequence of similar operations, or a change in behaviour. It is restated, never recomputed:
 * its id, rule, confidence and evidence are those of the finding.
 *
 * Order: most recent activity first, then the number of records it rests on, then id. That is an order of RECENCY. It says nothing
 * about how certain a discovery is; the level is shown beside it and is never used to sort. Nothing is ranked or recommended.
 *
 * Duplicates: two findings of one type resting on exactly the same records are one discovery. Anomalies are not here (they are
 * alerts), and neither are facts or per-record classifications.
 */

const KIND: Record<string, DiscoveryKind> = {
  'repeated-contract-interaction': 'pattern',
  'recurring-sequence': 'pattern',
  'approval-then-operation': 'relation',
  'sequential-same-operation': 'sequence',
  'successive-contract-interactions': 'sequence',
  'sequential-transfers-same-recipient': 'sequence',
  'behavior-change': 'change',
}

export const discoveryKindOf = (type: string): DiscoveryKind | null => KIND[type] ?? null

export function discoveryIdFor(findingId: string): string {
  return `discovery:${findingId}`
}

export function deriveDiscoveries(k: WalletKnowledge): DiscoveryView[] {
  if (k.sample.level === 'insufficient') return []
  const seen = new Set<string>()
  const { absorbedBy } = consolidations(k)
  const out: DiscoveryView[] = []
  for (const record of Object.values(k.findings)) {
    const f: Finding = record.finding
    const kind = discoveryKindOf(f.type)
    if (!kind || absorbedBy.has(f.id)) continue
    const signature = `${f.type}|${[...f.records].sort().join(',')}`
    if (seen.has(signature)) continue
    seen.add(signature)
    out.push({ id: discoveryIdFor(f.id), findingId: f.id, type: f.type, kind, epistemic: f.epistemic, level: f.confidence?.level ?? null, origin: f.rule, recordCount: f.records.length, recency: lastActivityAt(k, f.records), attributes: f.attributes })
  }
  return out.sort((a, b) => (b.recency ?? '').localeCompare(a.recency ?? '') || b.recordCount - a.recordCount || (a.id < b.id ? -1 : 1))
}
