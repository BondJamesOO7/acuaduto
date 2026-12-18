import type { SessionFinding } from '../interpretation/types.js'
import type { WalletKnowledge } from '../knowledge/types.js'

/** The latest timestamp among the records a finding rests on, when the snapshots have one. */
export function lastActivityAt(k: WalletKnowledge, records: string[]): string | null {
  let best: number | null = null
  for (const id of records) {
    const ts = k.evidence[id]?.timestamp
    const ms = ts ? Date.parse(ts) : NaN
    if (Number.isFinite(ms) && (best === null || ms > best)) best = ms
  }
  return best === null ? null : new Date(best).toISOString()
}


/** Hypotheses about runs of similar operations. Several runs of the same operation on the same contract say nearly the same thing. */
const CONSOLIDABLE = new Set(['sequential-same-operation', 'successive-contract-interactions', 'sequential-transfers-same-recipient'])

export interface Consolidation {
  /** The finding shown for the group: the one with the most recent activity. */
  representative: string
  /** Every finding of the group, representative included. All of them stay available by id. */
  ids: string[]
  /** The number of distinct records the group rests on. */
  records: number
}

/**
 * Groups near-identical findings: the same kind of run, on the same contract (or recipient), of the same method. Only the
 * PRESENTATION is consolidated: each finding keeps its id, its records and its evidence, and no transaction is merged or hidden.
 */
export function consolidations(k: WalletKnowledge): { byRepresentative: Map<string, Consolidation>; absorbedBy: Map<string, string> } {
  const groups = new Map<string, Array<{ id: string; at: string; records: string[] }>>()
  for (const r of Object.values(k.findings)) {
    const f = r.finding
    if (!CONSOLIDABLE.has(f.type)) continue
    const session = f as SessionFinding
    const method = f.attributes.method ?? f.attributes.methods ?? ''
    // What the run is ABOUT: the contract it called, or the recipient it paid. Never the transactions themselves (they differ per run).
    const subject = session.contracts?.length ? [...session.contracts].sort().join(',') : String(session.links?.[0]?.evidence?.[0]?.value ?? '')
    if (!subject) continue
    const key = `${f.type}|${subject}|${String(method)}`
    groups.set(key, [...(groups.get(key) ?? []), { id: f.id, at: lastActivityAt(k, f.records) ?? '', records: f.records }])
  }
  const byRepresentative = new Map<string, Consolidation>()
  const absorbedBy = new Map<string, string>()
  for (const list of groups.values()) {
    if (list.length < 2) continue
    const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at) || (a.id < b.id ? -1 : 1))
    const rep = sorted[0].id
    byRepresentative.set(rep, { representative: rep, ids: sorted.map((x) => x.id), records: new Set(sorted.flatMap((x) => x.records)).size })
    for (const x of sorted.slice(1)) absorbedBy.set(x.id, rep)
  }
  return { byRepresentative, absorbedBy }
}
