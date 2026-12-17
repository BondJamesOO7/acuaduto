import type { CanonicalEvent, CanonicalTransaction, Party, WalletContext } from '../types.js'
import type { EntityId } from '../ids.js'
import type { AttributeValue, EvidenceRecord, Finding, FindingCategory, FindingEvidence, RuleRef, Epistemic, Confidence } from './types.js'

export type Direction = 'outgoing' | 'incoming' | 'self' | 'other'

export function directionOf(from: Party | null, to: Party | null, wallet: EntityId): Direction {
  const fromMe = from?.id === wallet
  const toMe = to?.id === wallet
  if (fromMe && toMe) return 'self'
  if (fromMe) return 'outgoing'
  if (toMe) return 'incoming'
  return 'other'
}

export function timeMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const value = Date.parse(iso)
  return Number.isFinite(value) ? value : null
}

/** A read-only view of a context, prepared once, that all rules share. Nothing in it is re-sorted by time. */
export interface ContextView {
  ctx: WalletContext
  wallet: EntityId
  chain: EntityId
  /** Timeline entries in the order the source gave them (newest first). */
  entries: WalletContext['timeline']
  transactions: CanonicalTransaction[]
  events: CanonicalEvent[]
  /** Transactions started by the wallet, oldest first: the timeline read backwards, never sorted by timestamp. */
  initiated: CanonicalTransaction[]
  eventsOf(transaction: EntityId): CanonicalEvent[]
}

export function buildView(ctx: WalletContext): ContextView {
  const transactions: CanonicalTransaction[] = []
  const events: CanonicalEvent[] = []
  for (const entry of ctx.timeline) {
    const tx = ctx.entities.transactions[entry.id]
    if (tx) transactions.push(tx)
    const ev = ctx.entities.events[entry.id]
    if (ev) events.push(ev)
  }
  const initiated = transactions.filter((tx) => tx.from?.id === ctx.wallet.id).reverse()
  return {
    ctx,
    wallet: ctx.wallet.id,
    chain: ctx.chain.id,
    entries: ctx.timeline,
    transactions,
    events,
    initiated,
    eventsOf: (transaction) => (ctx.transactionEvents[transaction] ?? []).map((id) => ctx.entities.events[id]).filter((e): e is CanonicalEvent => Boolean(e)),
  }
}

export function evidenceRecord(ctx: WalletContext, id: EntityId): EvidenceRecord | null {
  const tx = ctx.entities.transactions[id]
  if (tx) {
    return {
      entity: tx.id,
      type: 'transaction',
      hash: tx.hash,
      logIndex: null,
      blockNumber: tx.block?.number ?? null,
      timestamp: tx.timestamp,
      from: tx.from?.address ?? null,
      to: tx.to?.address ?? null,
      method: tx.method,
      status: tx.status,
      statusBasis: tx.statusBasis,
      amountRaw: tx.value?.raw ?? null,
      amountDecimals: tx.value?.decimals ?? null,
      amountSymbol: tx.value?.symbol ?? null,
      token: null,
    }
  }
  const ev = ctx.entities.events[id]
  if (ev) {
    return {
      entity: ev.id,
      type: 'event',
      hash: ev.hash,
      logIndex: ev.logIndex,
      blockNumber: ev.block?.number ?? null,
      timestamp: ev.timestamp,
      from: ev.from?.address ?? null,
      to: ev.to?.address ?? null,
      method: ev.method,
      status: ev.status,
      statusBasis: ev.statusBasis,
      amountRaw: ev.amount.raw,
      amountDecimals: ev.amount.decimals,
      amountSymbol: ev.amount.symbol,
      token: ev.token,
    }
  }
  return null
}

/** Collects the minimal snapshot of every record a finding points at, once. */
export class EvidenceBook {
  readonly records: Record<string, EvidenceRecord> = {}
  constructor(private readonly ctx: WalletContext) {}
  note(ids: EntityId[]): void {
    for (const id of ids) {
      if (this.records[id]) continue
      const record = evidenceRecord(this.ctx, id)
      if (record) this.records[id] = record
    }
  }
}

export interface FindingInit {
  epistemic: Epistemic
  category: FindingCategory
  type: string
  description: string
  rule: RuleRef
  subject: string
  entities: EntityId[]
  records: EntityId[]
  evidence: FindingEvidence[]
  confidence: Confidence | null
  limitations?: string[]
  missing?: string[]
  attributes?: Record<string, AttributeValue>
}

/** The id depends only on the rule and the subject, so the same conclusion about the same record keeps its id. */
export function findingId(rule: RuleRef, subject: string): string {
  return `finding:${rule.id}:${subject}`
}

export function makeFinding(view: ContextView, book: EvidenceBook, init: FindingInit): Finding {
  const entities = [...new Set([view.wallet, ...init.entities])]
  const records = [...new Set(init.records)]
  book.note(records)
  return {
    id: findingId(init.rule, init.subject),
    epistemic: init.epistemic,
    category: init.category,
    type: init.type,
    description: init.description,
    chain: view.chain,
    wallet: view.wallet,
    entities,
    records,
    evidence: init.evidence,
    rule: init.rule,
    confidence: init.confidence,
    limitations: init.limitations ?? [],
    missing: init.missing ?? [],
    attributes: init.attributes ?? {},
  }
}

/** The wallet's transactions that have a named operation: the exact method names Activity Intelligence already recognises. */
export function isZeroOrNull(raw: string | null | undefined): boolean {
  return raw === null || raw === undefined || /^0+$/.test(raw)
}
