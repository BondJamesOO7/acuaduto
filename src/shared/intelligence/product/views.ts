import { CLASSIFICATION_TYPES } from '../reasoning/findings.js'
import type { Finding, SessionFinding } from '../interpretation/types.js'
import { caveatsOf, freshnessOf } from '../knowledge/queries.js'
import type { ContractKnowledge, FindingRecord, WalletKnowledge } from '../knowledge/types.js'
import { MAX_ACTIVITIES, API_SCHEMA } from './types.js'
import type { ApiMeta, ContractView, FindingDetail, FindingView, FindingsPage, PartialNote, RecordReading } from './types.js'
import { deriveAlerts } from './alerts.js'
import { consolidations, lastActivityAt } from './util.js'
import { deriveDiscoveries } from './discoveries.js'

/**
 * Pure views over one wallet's knowledge. Everything the API returns is built here from the same snapshot, so a finding, a
 * contract or an alert cannot differ between two calls made against the same revision. Nothing here reads a source.
 */

export interface ViewOptions {
  /** The explorer base of the network, for links. Null means "make no link". */
  explorerUrl: string | null
  now: number
}

const HASH = /^0x[0-9a-f]{64}$/
const ADDRESS = /^0x[0-9a-fA-F]{40}$/

export function toFindingView(k: WalletKnowledge, record: FindingRecord): FindingView {
  const f: Finding = record.finding
  const view: FindingView = {
    id: f.id,
    epistemic: f.epistemic,
    category: f.category,
    type: f.type,
    description: f.description,
    rule: f.rule,
    confidence: f.confidence ? { level: f.confidence.level, justification: f.confidence.justification, unmet: f.confidence.criteria.filter((c) => !c.met).map((c) => c.id) } : null,
    records: f.records,
    entities: f.entities,
    limitations: f.limitations,
    missing: f.missing,
    attributes: f.attributes,
    firstSeenRevision: record.firstSeenRevision,
    lastSeenRevision: record.lastSeenRevision,
    lastActivityAt: lastActivityAt(k, f.records),
  }
  if (f.category === 'session') {
    const s = f as SessionFinding
    view.session = { members: s.members, support: s.support, links: s.links.map((l) => ({ from: l.from, to: l.to, kind: l.kind })), window: s.window, contracts: s.contracts }
  }
  return view
}

const CATEGORY_RANK: Record<string, number> = { session: 0, anomaly: 1, pattern: 2, classification: 3, observation: 4 }

/**
 * Every finding of the snapshot, in a fixed order: sessions, anomalies, patterns, other per-wallet findings, observations.
 * Near-identical findings are marked: the group's representative says how many it stands for, the others say where they are shown.
 * Nothing is removed here, so a page of findings or a detail by id still reaches every one of them.
 */
export function allFindingViews(k: WalletKnowledge): FindingView[] {
  const { byRepresentative, absorbedBy } = consolidations(k)
  return Object.values(k.findings)
    .map((r, i) => {
      const view = toFindingView(k, r)
      const group = byRepresentative.get(view.id)
      if (group) view.consolidation = { size: group.ids.length, ids: group.ids, records: group.records }
      const into = absorbedBy.get(view.id)
      if (into) view.consolidatedInto = into
      return { view, i }
    })
    .sort((a, b) => (CATEGORY_RANK[a.view.category] ?? 9) - (CATEGORY_RANK[b.view.category] ?? 9) || a.i - b.i)
    .map((x) => x.view)
}

/** A per-record classification: it has a reading on the record instead of a place in the list of findings. */
export const isRecordClassification = (f: Pick<FindingView, 'category' | 'type'>): boolean => f.category === 'classification' && CLASSIFICATION_TYPES.has(f.type)

export function coverageNote(k: WalletKnowledge): string {
  return `Covers the ${MAX_ACTIVITIES} most recent records at most (the first page of transactions and the first page of token transfers). ${k.sample.historyComplete ? 'The loaded history is known to be complete.' : 'Older activity may exist and is not analysed.'}`
}

export function buildMeta(k: WalletKnowledge, origin: ApiMeta['origin'], options: ViewOptions, extraPartial: PartialNote[] = []): ApiMeta {
  const partial: PartialNote[] = [...extraPartial]
  for (const g of k.gaps) {
    if (g.code === 'section-unavailable') partial.push({ section: g.scope, code: 'unavailable' })
    else if (g.code === 'stale-reading') partial.push({ section: g.scope, code: 'stale-reading' })
    else if (g.code === 'history-incomplete') partial.push({ section: 'activity', code: 'history-incomplete' })
  }
  const unique = partial.filter((p, i) => partial.findIndex((q) => q.section === p.section && q.code === p.code) === i)
  const summary = Object.values(k.findings).find((r) => r.finding.type === 'activity-summary')?.finding.attributes
  const activities = typeof summary?.transactions === 'number' && typeof summary.events === 'number' ? summary.transactions + summary.events : k.sample.walletTransactions + k.sample.events
  return {
    schema: API_SCHEMA,
    subject: { chain: k.chain.key, caip2: k.chain.caip2, network: k.chain.name, wallet: k.wallet.id, address: k.wallet.address },
    origin,
    analyzedAt: k.confirmedAt,
    contentUpdatedAt: k.updatedAt,
    revision: k.revision,
    freshness: freshnessOf(k, options.now),
    coverage: { activities, maxActivities: MAX_ACTIVITIES, historyComplete: k.sample.historyComplete, sample: k.sample.level, dataState: k.source.overall, note: coverageNote(k) },
    limitations: [...new Set([...k.limitations, ...caveatsOf(k, options.now)])],
    partial: unique,
    storage: { class: 'cached', durable: false, shared: false },
    generatedAt: new Date(options.now).toISOString(),
  }
}

function readings(k: WalletKnowledge): Record<string, RecordReading> {
  const out: Record<string, RecordReading> = {}
  for (const r of Object.values(k.findings)) {
    const f = r.finding
    if (f.category !== 'classification' || !CLASSIFICATION_TYPES.has(f.type)) continue
    const record = f.records[0]
    if (!record) continue
    const method = f.attributes.method
    out[record] = { finding: f.id, type: f.type, epistemic: f.epistemic, level: f.confidence?.level ?? null, method: typeof method === 'string' ? method : null }
  }
  return out
}

export function contractViews(k: WalletKnowledge, options: ViewOptions): ContractView[] {
  const patterns = Object.values(k.findings).map((r) => r.finding).filter((f) => f.category === 'pattern')
  return Object.values(k.contracts)
    .sort((a, b) => b.interactions - a.interactions || (a.id < b.id ? -1 : 1))
    .slice(0, 20)
    .map((c: ContractKnowledge): ContractView => {
      const days = Object.entries(c.byDay).sort((a, b) => (a[0] < b[0] ? -1 : 1))
      return {
        id: c.id,
        address: c.address,
        roles: c.roles,
        identity: 'unknown',
        interactions: c.interactions,
        failedInteractions: c.failedInteractions,
        methods: c.methods,
        firstInteraction: c.firstInteraction,
        lastInteraction: c.lastInteraction,
        sessions: c.sessions,
        findings: patterns.filter((f) => f.entities.includes(c.id)).map((f) => f.id),
        records: c.records.slice(0, 20),
        evolution: c.interactions < 5 ? { unavailable: 'too-few-calls' } : days.length < 3 ? { unavailable: 'too-short-history' } : { byDay: days.map(([day, calls]) => ({ day, calls })) },
        explorerUrl: options.explorerUrl && ADDRESS.test(c.address) ? `${options.explorerUrl}/address/${c.address}` : null,
      }
    })
}

export function buildOverview(k: WalletKnowledge, options: ViewOptions) {
  const all = allFindingViews(k)
  const listed = all.filter((f) => !isRecordClassification(f) && !f.consolidatedInto)
  const alerts = deriveAlerts(k)
  const discoveries = deriveDiscoveries(k)
  const summaryAttrs = all.find((f) => f.type === 'activity-summary')?.attributes
  const num = (v: unknown): number => (typeof v === 'number' ? v : 0)
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
  return {
    counts: {
      findings: all.length,
      facts: all.filter((f) => f.epistemic === 'fact').length,
      interpretations: all.filter((f) => f.epistemic === 'interpretation').length,
      hypotheses: all.filter((f) => f.epistemic === 'hypothesis').length,
      sessions: all.filter((f) => f.category === 'session').length,
      patterns: all.filter((f) => f.category === 'pattern').length,
      anomalies: all.filter((f) => f.category === 'anomaly').length,
      alerts: alerts.filter((a) => a.state !== 'resolved').length,
      discoveries: discoveries.length,
      consolidated: all.filter((f) => f.consolidatedInto).length,
    },
    summary: summaryAttrs
      ? { transactions: num(summaryAttrs.transactions), events: num(summaryAttrs.events), walletTransactions: num(summaryAttrs.walletTransactions), failed: num(summaryAttrs.failed), firstTimestamp: str(summaryAttrs.firstTimestamp), lastTimestamp: str(summaryAttrs.lastTimestamp), activeDays: num(summaryAttrs.activeDays) }
      : null,
    findings: listed,
    readings: readings(k),
    contracts: contractViews(k, options),
    alerts,
    discoveries,
    notes: { alerts: k.sample.level === 'insufficient' ? ('sample-insufficient' as const) : ('ok' as const), discoveries: k.sample.level === 'insufficient' ? ('sample-insufficient' as const) : ('ok' as const) },
  }
}

export function buildDetail(k: WalletKnowledge, id: string, options: ViewOptions): FindingDetail | null {
  const record = k.findings[id]
  if (!record) return null
  const f = record.finding
  const records = []
  const unavailable: string[] = []
  for (const r of f.records) {
    const snap = k.evidence[r]
    if (!snap) unavailable.push(r)
    else records.push({ ...snap, explorerUrl: options.explorerUrl && HASH.test(snap.hash) ? `${options.explorerUrl}/tx/${snap.hash}` : null })
  }
  const mine = new Set(f.records)
  const related = Object.values(k.findings)
    .map((r) => r.finding)
    .filter((o) => o.id !== id && o.records.some((r) => mine.has(r)))
    .slice(0, 20)
    .map((o) => ({ id: o.id, type: o.type, epistemic: o.epistemic }))
  return {
    finding: toFindingView(k, record),
    criteria: f.confidence?.criteria ?? [],
    evidence: f.evidence,
    records,
    unavailable,
    related,
    alertId: deriveAlerts(k).find((a) => a.findingId === id)?.id ?? null,
    discoveryId: deriveDiscoveries(k).find((d) => d.findingId === id)?.id ?? null,
  }
}

/* ----- pagination ----- */

export interface FindingFilters {
  category?: string
  epistemic?: string
  type?: string
}

interface PageCursor {
  o: number
  r: number
}

export function encodePageCursor(c: PageCursor): string {
  return btoa(JSON.stringify(c)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodePageCursor(text: string): PageCursor | null {
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(text)) return null
  try {
    const value = JSON.parse(atob(text.replace(/-/g, '+').replace(/_/g, '/'))) as unknown
    if (typeof value !== 'object' || value === null) return null
    const { o, r } = value as { o?: unknown; r?: unknown }
    return Number.isInteger(o) && Number.isInteger(r) && (o as number) >= 0 && (o as number) <= 100_000 && (r as number) >= 0 ? { o: o as number, r: r as number } : null
  } catch {
    return null
  }
}

/**
 * A page of findings in the stable order of `allFindingViews`. The cursor carries the revision it was made for: when the
 * knowledge has changed since, the order may have changed too, so the page is refused instead of skipping or repeating items.
 */
export function pageFindings(k: WalletKnowledge, filters: FindingFilters, cursor: PageCursor | null, limit: number): FindingsPage | 'stale-cursor' {
  if (cursor && cursor.r !== k.revision) return 'stale-cursor'
  const list = allFindingViews(k).filter((f) => (!filters.category || f.category === filters.category) && (!filters.epistemic || f.epistemic === filters.epistemic) && (!filters.type || f.type === filters.type))
  const start = cursor?.o ?? 0
  const items = list.slice(start, start + limit)
  const next = start + items.length
  return { items, total: list.length, nextCursor: next < list.length ? encodePageCursor({ o: next, r: k.revision }) : null }
}
