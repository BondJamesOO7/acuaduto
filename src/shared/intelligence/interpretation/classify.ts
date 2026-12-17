import { interpretActivity, METHOD_TYPES } from '../../interpret.js'
import type { ActivityType } from '../../interpret.js'
import type { CanonicalEvent, CanonicalTransaction } from '../types.js'
import { parseEntityId } from '../ids.js'
import { confidenceFrom, criterion } from './confidence.js'
import { APPROVAL_NOTE, CONTRACT_NOTE, RULES } from './rules.js'
import { directionOf, isZeroOrNull, makeFinding } from './records.js'
import type { ContextView, EvidenceBook } from './records.js'
import type { AttributeValue, Finding, FindingEvidence } from './types.js'

/**
 * One classification per record, produced by the SAME function the screens use (`interpretActivity`), so the engine and the
 * Activity Intelligence can never disagree about what a row is. This file only adds what the screens do not carry:
 * the rule, the evidence, the criteria, and the difference between naming a method and confirming its effect.
 */

type Effect = 'movement-observed' | 'no-movement-in-loaded-records' | 'not-applicable'

function txEffect(view: ContextView, tx: CanonicalTransaction): { effect: Effect; events: number } {
  const events = view.eventsOf(tx.id).length
  if (tx.status === 'failed' || tx.status === 'pending') return { effect: 'not-applicable', events }
  if (!isZeroOrNull(tx.value?.raw) || events > 0) return { effect: 'movement-observed', events }
  return { effect: 'no-movement-in-loaded-records', events }
}

function txEvidence(tx: CanonicalTransaction): FindingEvidence[] {
  const out: FindingEvidence[] = [
    { entity: tx.id, field: 'kind', value: tx.kind },
    { entity: tx.id, field: 'status', value: tx.status },
  ]
  if (tx.method) out.push({ entity: tx.id, field: 'method', value: tx.method })
  if (tx.to) out.push({ entity: tx.id, field: 'to', value: tx.to.address })
  if (tx.value) out.push({ entity: tx.id, field: 'value.raw', value: tx.value.raw })
  return out
}

function classifyTransaction(view: ContextView, book: EvidenceBook, tx: CanonicalTransaction): Finding {
  const direction = directionOf(tx.from, tx.to, view.wallet)
  const interp = interpretActivity({ kind: tx.kind, direction: direction === 'other' ? 'other' : direction === 'outgoing' ? 'outgoing' : direction === 'incoming' ? 'incoming' : 'self', method: tx.method })
  const { effect, events } = txEffect(view, tx)
  const named = interp.basis === 'method-name'
  const limitations: string[] = []
  const missing: string[] = []
  if (named) limitations.push(CONTRACT_NOTE)
  if (interp.type === 'approval') {
    limitations.push(APPROVAL_NOTE)
    missing.push('The allowance actually granted and whether it was used')
  }
  if (tx.status === 'failed') limitations.push('Reported as failed: its intended effect is not expected to have taken place.')
  if (tx.status === 'pending') limitations.push('Pending: the outcome is not known yet.')
  if (effect === 'no-movement-in-loaded-records') missing.push('Events of this transaction may not be loaded')
  // A call to a token contract whose own transfer events are loaded: the screens show the pair as one row.
  const tokenCall = Boolean(tx.to) && view.eventsOf(tx.id).some((e) => parseEntityId(e.token)?.type === 'token' && (parseEntityId(e.token) as { address: string }).address === tx.to?.address.toLowerCase())
  if (tokenCall) limitations.push('A call to a token contract. Its transfer events are separate records, interpreted on their own; the screens show the pair as one row.')
  if (interp.type === 'unidentified') missing.push('The record does not carry enough data to say what it is')

  const criteria = named
    ? [
        criterion('method-name-exact', 'required', true, `The indexer decoded the method as "${tx.method ?? ''}".`),
        criterion('recipient-is-contract', 'supporting', tx.toKind === 'contract', 'The indexer marked the recipient as a contract.'),
        criterion('transaction-succeeded', 'supporting', tx.status === 'success', 'The indexer reports the transaction as successful.'),
        ...(interp.type === 'approval' ? [criterion('arguments-decoded', 'supporting', tx.approval !== null, 'The approve arguments were decoded.')] : []),
        criterion('contract-semantics-verified', 'unverifiable', false, 'Meridian does not read the contract; the name is not proof of behaviour.'),
      ]
    : null

  const epistemic = interp.inferred ? 'interpretation' : 'fact'
  return makeFinding(view, book, {
    epistemic,
    category: 'classification',
    type: interp.type,
    description: describe(interp.type, tx.method),
    rule: RULES.classification,
    subject: tx.id,
    entities: [tx.id, ...(tx.to ? [tx.to.id] : []), ...(tx.approval ? [tx.approval.spender.id] : [])],
    records: [tx.id],
    evidence: [...txEvidence(tx), ...(tx.approval ? [{ entity: tx.id, field: 'approval.spender', value: tx.approval.spender.address }] : [])],
    confidence: criteria ? confidenceFrom(criteria) : null,
    limitations,
    missing,
    attributes: {
      recordType: 'transaction',
      basis: interp.basis,
      direction,
      method: tx.method,
      status: tx.status,
      statusBasis: tx.statusBasis,
      toKind: tx.toKind,
      effect,
      events,
      approvalKind: tx.approval?.kind ?? null,
      tokenCall,
    },
  })
}

function classifyEvent(view: ContextView, book: EvidenceBook, ev: CanonicalEvent): Finding {
  const direction = directionOf(ev.from, ev.to, view.wallet)
  const interp = interpretActivity({ kind: 'token-transfer', direction, method: ev.method })
  const transactionLoaded = Boolean(view.ctx.entities.transactions[ev.transaction])
  const missing: string[] = []
  if (!transactionLoaded) missing.push('The transaction record of this event is not loaded')
  if (interp.type === 'unidentified') missing.push('The record does not carry enough data to say what it is')
  return makeFinding(view, book, {
    epistemic: 'fact',
    category: 'classification',
    type: interp.type,
    description: describe(interp.type, null),
    rule: RULES.classification,
    subject: ev.id,
    entities: [ev.id, ev.transaction, ev.token, ...(ev.from ? [ev.from.id] : []), ...(ev.to ? [ev.to.id] : [])],
    records: [ev.id, ...(transactionLoaded ? [ev.transaction] : [])],
    evidence: [
      { entity: ev.id, field: 'from', value: ev.from?.address ?? null },
      { entity: ev.id, field: 'to', value: ev.to?.address ?? null },
      { entity: ev.id, field: 'amount.raw', value: ev.amount.raw },
      { entity: ev.id, field: 'logIndex', value: ev.logIndex },
    ],
    confidence: null,
    limitations: ['The token name, symbol and decimals are claims made by whoever created the token; the identity is not verified.'],
    missing,
    attributes: {
      recordType: 'event',
      basis: interp.basis,
      direction,
      method: ev.method,
      status: ev.status,
      statusBasis: ev.statusBasis,
      effect: 'movement-observed',
      transactionLoaded,
    },
  })
}

const TEXT: Record<ActivityType, string> = {
  'transfer-sent': 'The wallet sent assets (a transfer record names it as the sender).',
  'transfer-received': 'The wallet received assets (a transfer record names it as the recipient).',
  'transfer-self': 'The wallet sent assets to itself.',
  approval: 'A call to a method named "approve". It grants a permission; it is not a transfer.',
  bet: 'A call to a method named "bet".',
  'create-market': 'A call to a method named "createMarket".',
  'contract-interaction': 'A call to a contract. Nothing more is claimed.',
  'contract-creation': 'A contract was created by this transaction.',
  unidentified: 'The record does not carry enough data to classify it.',
}

function describe(type: ActivityType, method: string | null): string {
  return method && TEXT[type] && type === 'contract-interaction' ? `${TEXT[type]} Method reported: "${method}".` : TEXT[type]
}

/** The transaction hash groups events: several events in one transaction are one transaction, not several. */
function multiEvent(view: ContextView, book: EvidenceBook, txId: string): Finding | null {
  const events = view.eventsOf(txId)
  if (events.length < 2) return null
  const tx = view.ctx.entities.transactions[txId]
  return makeFinding(view, book, {
    epistemic: 'fact',
    category: 'observation',
    type: 'multi-event-transaction',
    description: `One transaction emitted ${events.length} transfer events. They are separate events of a single transaction.`,
    rule: RULES.multiEvent,
    subject: txId,
    entities: [txId, ...events.map((e) => e.id)],
    records: [...(tx ? [tx.id] : []), ...events.map((e) => e.id)],
    evidence: events.map((e) => ({ entity: e.id, field: 'logIndex', value: e.logIndex })),
    confidence: null,
    limitations: ['Events are not transactions. Counting them as transactions would overstate activity.'],
    attributes: { events: events.length, transactionLoaded: Boolean(tx) },
  })
}

/**
 * A hypothesis, never an interpretation: value left the wallet in the same transaction as a call to a method named "bet" or
 * "createMarket". It may be the stake or the seed. No record says so.
 */
function valueWithCall(view: ContextView, book: EvidenceBook, tx: CanonicalTransaction): Finding | null {
  const type = tx.method && Object.prototype.hasOwnProperty.call(METHOD_TYPES, tx.method) ? METHOD_TYPES[tx.method] : null
  if (!type || (type !== 'bet' && type !== 'create-market')) return null
  if (tx.status !== 'success' || tx.from?.id !== view.wallet) return null
  const outgoing = view.eventsOf(tx.id).filter((e) => e.from?.id === view.wallet)
  const nativeOut = !isZeroOrNull(tx.value?.raw)
  if (!nativeOut && outgoing.length === 0) return null
  const criteria = [
    criterion('same-transaction', 'required', true, 'The movement and the call share one transaction hash.'),
    criterion('wallet-is-sender', 'required', true, 'The transaction was started by the wallet.'),
    criterion('outgoing-movement-observed', 'supporting', true, nativeOut ? 'A native value was sent with the call.' : 'A transfer event shows tokens leaving the wallet.'),
    criterion('movement-purpose-verified', 'unverifiable', false, 'No record says why the assets moved.'),
  ]
  const attributes: Record<string, AttributeValue> = { method: tx.method, nativeValueRaw: nativeOut ? (tx.value?.raw ?? null) : null, outgoingEvents: outgoing.length }
  return makeFinding(view, book, {
    epistemic: 'hypothesis',
    category: 'classification',
    type: 'value-moved-with-named-call',
    description: `Assets left the wallet in the same transaction as a call to "${tx.method ?? ''}". They may be the stake or seed of that operation. No record confirms the link.`,
    rule: RULES.valueWithCall,
    subject: tx.id,
    entities: [tx.id, ...outgoing.map((e) => e.id), ...(tx.to ? [tx.to.id] : [])],
    records: [tx.id, ...outgoing.map((e) => e.id)],
    evidence: [{ entity: tx.id, field: 'method', value: tx.method }, ...outgoing.map((e) => ({ entity: e.id, field: 'amount.raw', value: e.amount.raw }))],
    confidence: confidenceFrom(criteria, 'low'),
    limitations: [CONTRACT_NOTE, 'Same transaction is not the same purpose.'],
    missing: ['What the contract does with the assets'],
    attributes,
  })
}

/** Classifications in timeline order, then the transaction-level observations and hypotheses. */
export function classifyAll(view: ContextView, book: EvidenceBook): Finding[] {
  const out: Finding[] = []
  const grouped: Finding[] = []
  const hypotheses: Finding[] = []
  for (const entry of view.entries) {
    const tx = view.ctx.entities.transactions[entry.id]
    const ev = view.ctx.entities.events[entry.id]
    if (tx) {
      out.push(classifyTransaction(view, book, tx))
      const hyp = valueWithCall(view, book, tx)
      if (hyp) hypotheses.push(hyp)
    } else if (ev) out.push(classifyEvent(view, book, ev))
  }
  for (const txId of Object.keys(view.ctx.transactionEvents)) {
    const f = multiEvent(view, book, txId)
    if (f) grouped.push(f)
  }
  return [...out, ...grouped, ...hypotheses]
}
