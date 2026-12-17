import type { EvidenceRecord, Finding, SessionFinding } from '../interpretation/types.js'
import type { ActivityType } from '../../interpret.js'
import type { EntityId } from '../ids.js'
import type { ContractKnowledge, FreshnessStatus, QueryResult, WalletKnowledge } from './types.js'

/**
 * Structured questions over one wallet's knowledge. Every function is pure: it reads a snapshot and returns a `QueryResult`
 * that carries the snapshot's freshness and the caveats a reader must keep in mind (stale, partial history, small sample,
 * unresolved conflicts), so an answer is never separated from how much it can be trusted.
 */

export function freshnessOf(k: WalletKnowledge, now: number): FreshnessStatus {
  if (k.invalidated) return 'invalidated'
  return now - Date.parse(k.confirmedAt) > k.staleAfterMs ? 'stale' : 'fresh'
}

export function caveatsOf(k: WalletKnowledge, now: number): string[] {
  const out: string[] = []
  const fresh = freshnessOf(k, now)
  if (fresh === 'stale') out.push('This knowledge has not been confirmed recently and may be out of date.')
  if (fresh === 'invalidated') out.push(`This knowledge was invalidated${k.invalidated ? ` (${k.invalidated.reason})` : ''} and should be recomputed.`)
  if (k.source.overall === 'unavailable' || k.source.overall === 'stale' || k.source.overall === 'partial') out.push(`The data it was computed from was "${k.source.overall}".`)
  if (!k.sample.historyComplete) out.push('The loaded history is not known to be complete.')
  if (k.sample.level === 'insufficient') out.push('The sample is too small to look for patterns.')
  if (k.conflicts.length) out.push(`${k.conflicts.length} unresolved conflict(s) between sources.`)
  return out
}

const result = <T>(k: WalletKnowledge, now: number, all: T[], limit: number | undefined): QueryResult<T> => {
  const items = limit === undefined ? all : all.slice(0, Math.max(0, limit))
  return { items, total: all.length, truncated: items.length < all.length, freshness: freshnessOf(k, now), caveats: caveatsOf(k, now) }
}

const all = (k: WalletKnowledge): Finding[] => Object.values(k.findings).map((r) => r.finding)

export interface FindingFilter {
  epistemic?: Finding['epistemic']
  category?: Finding['category']
  type?: string
  limit?: number
}

const matches = (f: Finding, filter: FindingFilter): boolean => (!filter.epistemic || f.epistemic === filter.epistemic) && (!filter.category || f.category === filter.category) && (!filter.type || f.type === filter.type)

/** Q: which activities were identified for this wallet? Classification findings, in the order the records came. */
export function activities(k: WalletKnowledge, now: number, filter: FindingFilter & { activityType?: ActivityType } = {}): QueryResult<Finding> {
  const list = all(k).filter((f) => f.category === 'classification' && f.type !== 'value-moved-with-named-call' && matches(f, { ...filter, type: filter.activityType ?? filter.type }))
  return result(k, now, list, filter.limit)
}

/** Q: which contracts appear most often? Ties are broken by address so the order is stable. */
export function contractsByFrequency(k: WalletKnowledge, now: number, options: { limit?: number; minInteractions?: number } = {}): QueryResult<ContractKnowledge> {
  const list = Object.values(k.contracts)
    .filter((c) => c.interactions >= (options.minInteractions ?? 1))
    .sort((a, b) => b.interactions - a.interactions || (a.id < b.id ? -1 : 1))
  return result(k, now, list, options.limit)
}

/** Q: which sessions were identified? Each is a candidate layer over records that stay individually available. */
export function sessions(k: WalletKnowledge, now: number, filter: { epistemic?: 'interpretation' | 'hypothesis'; limit?: number } = {}): QueryResult<SessionFinding> {
  const list = all(k).filter((f): f is SessionFinding => f.category === 'session' && (!filter.epistemic || f.epistemic === filter.epistemic))
  return result(k, now, list, filter.limit)
}

/** Q: which patterns were observed? */
export function patterns(k: WalletKnowledge, now: number, limit?: number): QueryResult<Finding> {
  return result(k, now, all(k).filter((f) => f.category === 'pattern'), limit)
}

export function anomalies(k: WalletKnowledge, now: number, limit?: number): QueryResult<Finding> {
  return result(k, now, all(k).filter((f) => f.category === 'anomaly'), limit)
}

/**
 * Q: which interpretations have enough evidence? An interpretation counts as sufficiently supported when every required
 * criterion is met (always true for an emitted finding), its level is "medium" or "high", and it points at least one record.
 * Hypotheses are never included, and neither are facts (a fact needs no confidence).
 */
export function wellSupported(k: WalletKnowledge, now: number, limit?: number): QueryResult<Finding> {
  return result(
    k,
    now,
    all(k).filter((f) => f.epistemic === 'interpretation' && f.confidence !== null && f.confidence.level !== 'low' && f.records.length > 0),
    limit,
  )
}

/** Q: which relations remain hypotheses? Nothing here has been confirmed by a record. */
export function hypotheses(k: WalletKnowledge, now: number, limit?: number): QueryResult<Finding> {
  return result(k, now, all(k).filter((f) => f.epistemic === 'hypothesis'), limit)
}

export interface IncompleteReport {
  freshness: FreshnessStatus
  gaps: WalletKnowledge['gaps']
  conflicts: WalletKnowledge['conflicts']
  sample: WalletKnowledge['sample']
  /** Findings that name something missing. */
  findingsWithMissing: Array<{ id: string; type: string; missing: string[] }>
}

/** Q: what is incomplete or out of date? */
export function incomplete(k: WalletKnowledge, now: number): QueryResult<IncompleteReport> {
  const report: IncompleteReport = {
    freshness: freshnessOf(k, now),
    gaps: k.gaps,
    conflicts: k.conflicts,
    sample: k.sample,
    findingsWithMissing: all(k)
      .filter((f) => f.missing.length > 0)
      .map((f) => ({ id: f.id, type: f.type, missing: f.missing })),
  }
  return result(k, now, [report], undefined)
}

export function relatedTo(k: WalletKnowledge, now: number, entity: EntityId, limit?: number): QueryResult<Finding> {
  return result(k, now, all(k).filter((f) => f.entities.includes(entity) || f.records.includes(entity)), limit)
}

export interface EvidenceTrail {
  finding: Finding
  /** The snapshots of the original records the finding points at. */
  records: EvidenceRecord[]
  /** Records the finding points at whose snapshot is not held (the finding is then not fully auditable from here). */
  unavailable: EntityId[]
}

/** Every finding can be traced back to the original records it rests on. */
export function evidenceFor(k: WalletKnowledge, findingId: string): EvidenceTrail | null {
  const record = k.findings[findingId]
  if (!record) return null
  const records: EvidenceRecord[] = []
  const unavailable: EntityId[] = []
  for (const id of record.finding.records) {
    const snapshot = k.evidence[id]
    if (snapshot) records.push(snapshot)
    else unavailable.push(id)
  }
  return { finding: record.finding, records, unavailable }
}
