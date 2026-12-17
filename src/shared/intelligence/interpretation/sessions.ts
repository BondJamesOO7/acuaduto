import { METHOD_TYPES } from '../../interpret.js'
import type { ActivitySessionDetector, CanonicalTransaction, WalletContext } from '../types.js'
import type { EntityId } from '../ids.js'
import { entityId, parseEntityId } from '../ids.js'
import { confidenceFrom, criterion } from './confidence.js'
import { CONTRACT_NOTE, LIMITS, RULES } from './rules.js'
import { EvidenceBook, buildView, makeFinding, timeMs } from './records.js'
import type { ContextView } from './records.js'
import type { Criterion, FindingEvidence, RuleRef, SessionFinding } from './types.js'

/**
 * Activity sessions: a LAYER above the records. A session never merges, hides or replaces a transaction or an event; every
 * record stays individually available. A session exists only when explicit, checkable criteria hold, and it always carries
 * the criteria, the reason for each link, and what is not established.
 *
 * Time and similarity are never enough on their own:
 *  - Two transactions in the same minute are NOT related because of that.
 *  - Two calls to the same contract are NOT related because of that.
 *  - Similar values are NOT related because of that.
 * The only STRUCTURAL link is an approval whose spender is the contract of a later call (a relation stated by the records).
 * Everything else is a hypothesis built from "the same operation, in a row, with no other wallet transaction in between, each
 * within a stated gap of the last", and it says that nothing shows the records are related.
 */

const named = (tx: CanonicalTransaction): string | null =>
  tx.method && Object.prototype.hasOwnProperty.call(METHOD_TYPES, tx.method) && METHOD_TYPES[tx.method] !== 'approval' ? tx.method : null
const contractOf = (tx: CanonicalTransaction): EntityId | null => (tx.toKind === 'contract' && tx.to ? tx.to.id : null)
const isApprovalTo = (tx: CanonicalTransaction, spender: EntityId): boolean => tx.method === 'approve' && tx.status === 'success' && tx.approval?.spender.id === spender

function gapMs(a: CanonicalTransaction | { timestamp: string | null }, b: { timestamp: string | null }): number | null {
  const ta = timeMs(a.timestamp)
  const tb = timeMs(b.timestamp)
  return ta === null || tb === null ? null : Math.abs(tb - ta)
}

function window(items: Array<{ timestamp: string | null }>, gaps: number[]) {
  const times = items.map((i) => timeMs(i.timestamp)).filter((t): t is number => t !== null)
  return {
    first: items[0]?.timestamp ?? null,
    last: items[items.length - 1]?.timestamp ?? null,
    maxGapSeconds: gaps.length ? Math.round(Math.max(...gaps) / 1000) : times.length ? 0 : null,
  }
}

interface RunInput {
  rule: RuleRef
  type: string
  description: string
  members: EntityId[]
  support: EntityId[]
  contracts: EntityId[]
  links: SessionFinding['links']
  timestamps: Array<{ timestamp: string | null }>
  gaps: number[]
  criteria: Criterion[]
  cap: 'low' | 'medium'
  epistemic: 'interpretation' | 'hypothesis'
  evidence: FindingEvidence[]
  limitations: string[]
  missing: string[]
  attributes: Record<string, string | number | boolean | null>
}

function session(view: ContextView, book: EvidenceBook, run: RunInput): SessionFinding | null {
  const confidence = confidenceFrom(run.criteria, run.cap)
  if (!confidence) return null
  const base = makeFinding(view, book, {
    epistemic: run.epistemic,
    category: 'session',
    type: run.type,
    description: run.description,
    rule: run.rule,
    // Anchored at the OLDEST member, so a session that grows with newer activity keeps its id.
    subject: run.members[0],
    entities: [...run.members, ...run.contracts],
    records: run.members,
    evidence: run.evidence,
    confidence,
    limitations: run.limitations,
    missing: run.missing,
    attributes: run.attributes,
  })
  return { ...base, category: 'session', members: run.members, support: run.support, links: run.links, window: window(run.timestamps, run.gaps), contracts: run.contracts }
}

/** Splits an oldest-first sequence into runs of neighbours that share a key, never skipping a wallet transaction. */
function runsOf<T>(items: T[], keyOf: (item: T) => string | null, linked: (prev: T, next: T) => boolean): T[][] {
  const runs: T[][] = []
  let current: T[] = []
  let currentKey: string | null = null
  for (const item of items) {
    const key = keyOf(item)
    if (key !== null && current.length && key === currentKey && linked(current[current.length - 1], item)) current.push(item)
    else {
      if (current.length) runs.push(current)
      current = key === null ? [] : [item]
      currentKey = key
    }
  }
  if (current.length) runs.push(current)
  return runs
}

const MINUTES = (ms: number) => Math.round(ms / 60_000)

/** S1. Interpretation (structural): an approval whose spender is the contract the wallet calls next. */
function approvalThenOperation(view: ContextView, book: EvidenceBook): SessionFinding[] {
  const out: SessionFinding[] = []
  const used = new Set<EntityId>()
  const seq = view.initiated
  seq.forEach((a, i) => {
    if (a.method !== 'approve' || a.status !== 'success' || !a.approval) return
    const spender = a.approval.spender.id
    const b = seq.slice(i + 1).find((t) => t.method !== 'approve' && contractOf(t) === spender && !used.has(t.id))
    if (!b) return
    const gap = gapMs(a, b)
    const withinWindow = gap !== null && gap <= LIMITS.approvalWindowMs
    const tokenId = a.to ? entityId.token(view.ctx.chain.caip2, a.to.address) : null
    const tokenMoved = tokenId !== null && view.eventsOf(b.id).some((e) => e.from?.id === view.wallet && e.token === tokenId)
    const criteria = [
      criterion('same-wallet-and-network', 'required', true, 'Both transactions were started by the wallet on this network.'),
      criterion('spender-is-target-contract', 'required', true, 'The approved spender is the contract called next.'),
      criterion('approval-succeeded', 'required', true, 'The approval transaction succeeded.'),
      criterion('operation-within-window', 'required', withinWindow, `The call follows the approval within ${MINUTES(LIMITS.approvalWindowMs)} minutes (a bound, not proof).`),
      criterion('approved-token-moved-in-operation', 'supporting', tokenMoved, 'A transfer event of the approved token leaves the wallet in the operation.'),
      criterion('operation-succeeded', 'supporting', b.status === 'success', 'The operation succeeded.'),
      criterion('contract-semantics-verified', 'unverifiable', false, 'Meridian does not read the contract.'),
    ]
    const s = session(view, book, {
      rule: RULES.approvalThenOperation,
      type: 'approval-then-operation',
      description: `An approval to a spender, followed by a call to that same contract. The records show the spender is the called contract${tokenMoved ? ' and that the approved token left the wallet in the call' : ''}.`,
      members: [a.id, b.id],
      support: [a.id],
      contracts: [spender],
      links: [{ from: a.id, to: b.id, kind: 'approval-spender-is-target', evidence: [{ entity: a.id, field: 'approval.spender', value: a.approval.spender.address }, { entity: b.id, field: 'to', value: b.to?.address ?? null }] }],
      timestamps: [a, b],
      gaps: gap === null ? [] : [gap],
      criteria,
      cap: 'medium',
      epistemic: 'interpretation',
      evidence: [{ entity: a.id, field: 'approval.spender', value: a.approval.spender.address }, { entity: b.id, field: 'method', value: b.method }],
      limitations: [CONTRACT_NOTE, 'An approval followed by a call does not prove the call used the approval.'],
      missing: tokenMoved ? [] : ['A token movement in the call that uses the approved token'],
      attributes: { operationMethod: b.method, gapSeconds: gap === null ? null : Math.round(gap / 1000), tokenMoved },
    })
    if (s) {
      used.add(b.id)
      out.push(s)
    }
  })
  return out
}

/** S2. Hypothesis: the same named operation on the same contract, in a row, with approvals to that contract allowed in between. */
function sequentialOperation(view: ContextView, book: EvidenceBook): SessionFinding[] {
  const out: SessionFinding[] = []
  // Approvals to the run's contract do not break the run; they are kept as support.
  const seq = view.initiated
  let ops: CanonicalTransaction[] = []
  let support: CanonicalTransaction[] = []
  let key: string | null = null
  let pending: CanonicalTransaction[] = []
  const close = () => {
    if (ops.length >= LIMITS.sessionMinMembers) {
      const gaps = ops.slice(1).map((t, i) => gapMs(ops[i], t) ?? 0)
      const members = [...ops, ...support].sort((x, y) => seq.indexOf(x) - seq.indexOf(y))
      const method = named(ops[0])
      const contract = contractOf(ops[0])
      const s = session(view, book, {
        rule: RULES.sequentialOperation,
        type: 'sequential-same-operation',
        description: `${ops.length} calls to "${method ?? ''}" on the same contract in a row, each within ${MINUTES(LIMITS.sessionMaxGapMs)} minutes of the previous one and with no other transaction from the wallet in between. They may belong to one activity. The records do not show that they are related.`,
        members: members.map((t) => t.id),
        support: support.map((t) => t.id),
        contracts: contract ? [contract] : [],
        links: ops.slice(1).map((t, i) => ({ from: ops[i].id, to: t.id, kind: 'same-contract-same-method-consecutive', evidence: [{ entity: t.id, field: 'method', value: t.method }, { entity: t.id, field: 'to', value: t.to?.address ?? null }] })),
        timestamps: members,
        gaps,
        criteria: [
          criterion('same-wallet-and-network', 'required', true, 'All started by the wallet on this network.'),
          criterion('same-contract', 'required', true, 'Every call targets the same contract.'),
          criterion('same-method-name', 'required', true, `Every call names the method "${method ?? ''}".`),
          criterion('consecutive-without-other-wallet-transactions', 'required', true, 'No other transaction from the wallet lies between them.'),
          criterion('gaps-measured-and-within-limit', 'required', true, `Each gap to the previous call is known and at most ${MINUTES(LIMITS.sessionMaxGapMs)} minutes.`),
          criterion('three-or-more-calls', 'supporting', ops.length >= 3, 'At least three calls.'),
          criterion('all-succeeded', 'supporting', ops.every((t) => t.status === 'success'), 'Every call succeeded.'),
          criterion('shared-purpose-shown', 'unverifiable', false, 'No record shows the calls serve one purpose.'),
        ],
        cap: 'low',
        epistemic: 'hypothesis',
        evidence: ops.map((t) => ({ entity: t.id, field: 'method', value: t.method })),
        limitations: [CONTRACT_NOTE, 'Similar transactions close in time are not proof of one activity. Each transaction is still its own record.'],
        missing: ['Any record linking the calls to one purpose'],
        attributes: { method, operations: ops.length, support: support.length, failed: ops.filter((t) => t.status === 'failed').length, maxGapSeconds: gaps.length ? Math.round(Math.max(...gaps) / 1000) : 0 },
      })
      if (s) out.push(s)
    }
    ops = []
    support = []
    pending = []
    key = null
  }
  for (const t of seq) {
    const op = named(t)
    const contract = contractOf(t)
    if (op && contract) {
      const k = `${contract}|${op}`
      const gap = ops.length ? gapMs(ops[ops.length - 1], t) : null
      if (ops.length && k === key && gap !== null && gap <= LIMITS.sessionMaxGapMs) {
        support.push(...pending)
        pending = []
        ops.push(t)
      } else {
        close()
        ops = [t]
        key = k
      }
    } else if (ops.length && t.approval && isApprovalTo(t, contractOf(ops[0]) ?? '')) {
      pending.push(t)
    } else close()
  }
  close()
  return out
}

/** S3. Hypothesis: three or more wallet transactions in a row to one contract that are not already one named operation. */
function successiveContract(view: ContextView, book: EvidenceBook): SessionFinding[] {
  const out: SessionFinding[] = []
  const runs = runsOf(
    view.initiated,
    (t) => contractOf(t),
    (a, b) => {
      const gap = gapMs(a, b)
      return gap !== null && gap <= LIMITS.sessionMaxGapMs
    },
  )
  for (const run of runs) {
    if (run.length < LIMITS.successiveMinMembers) continue
    const names = new Set(run.map((t) => named(t)))
    if (names.size === 1 && !names.has(null)) continue // already described as a sequence of one named operation
    const gaps = run.slice(1).map((t, i) => gapMs(run[i], t) ?? 0)
    const contract = contractOf(run[0]) as EntityId
    // Calls to a token contract are transfers and approvals, described by their own rules; this one is for other contracts.
    if (view.ctx.entities.contracts[contract]?.roles.includes('token')) continue
    const methods = [...new Set(run.map((t) => t.method ?? ''))]
    const s = session(view, book, {
      rule: RULES.successiveContract,
      type: 'successive-contract-interactions',
      description: `${run.length} transactions from the wallet to the same contract in a row, each within ${MINUTES(LIMITS.sessionMaxGapMs)} minutes of the previous one. They may belong to one activity. The records do not show that they are related.`,
      members: run.map((t) => t.id),
      support: [],
      contracts: [contract],
      links: run.slice(1).map((t, i) => ({ from: run[i].id, to: t.id, kind: 'same-contract-consecutive', evidence: [{ entity: t.id, field: 'to', value: t.to?.address ?? null }] })),
      timestamps: run,
      gaps,
      criteria: [
        criterion('same-wallet-and-network', 'required', true, 'All started by the wallet on this network.'),
        criterion('same-contract', 'required', true, 'Every transaction targets the same contract.'),
        criterion('consecutive-without-other-wallet-transactions', 'required', true, 'No other transaction from the wallet lies between them.'),
        criterion('gaps-measured-and-within-limit', 'required', true, `Each gap is known and at most ${MINUTES(LIMITS.sessionMaxGapMs)} minutes.`),
        criterion('five-or-more-transactions', 'supporting', run.length >= 5, 'At least five transactions.'),
        criterion('shared-purpose-shown', 'unverifiable', false, 'No record shows a shared purpose.'),
      ],
      cap: 'low',
      epistemic: 'hypothesis',
      evidence: run.map((t) => ({ entity: t.id, field: 'to', value: t.to?.address ?? null })),
      limitations: [CONTRACT_NOTE, 'A contract is not necessarily a protocol, and using it repeatedly is not proof of one workflow.'],
      missing: ['Any record linking the transactions to one purpose'],
      attributes: { transactions: run.length, methods: methods.join(','), maxGapSeconds: gaps.length ? Math.round(Math.max(...gaps) / 1000) : 0 },
    })
    if (s) out.push(s)
  }
  return out
}

interface Outgoing {
  id: EntityId
  to: EntityId
  kind: 'native' | 'token'
  timestamp: string | null
}

/** S4. Hypothesis: three or more outgoing transfers in a row to the same recipient. */
function sequentialTransfers(view: ContextView, book: EvidenceBook): SessionFinding[] {
  const out: SessionFinding[] = []
  const seq: Outgoing[] = []
  for (const entry of [...view.entries].reverse()) {
    const tx = view.ctx.entities.transactions[entry.id]
    const ev = view.ctx.entities.events[entry.id]
    if (tx && tx.kind === 'native-transfer' && tx.from?.id === view.wallet && tx.to && tx.to.id !== view.wallet && tx.status === 'success') seq.push({ id: tx.id, to: tx.to.id, kind: 'native', timestamp: tx.timestamp })
    else if (ev && ev.from?.id === view.wallet && ev.to && ev.to.id !== view.wallet) seq.push({ id: ev.id, to: ev.to.id, kind: 'token', timestamp: ev.timestamp })
  }
  const runs = runsOf(
    seq,
    (o) => o.to,
    (a, b) => {
      const gap = gapMs(a, b)
      return gap !== null && gap <= LIMITS.sessionMaxGapMs
    },
  )
  for (const run of runs) {
    if (run.length < LIMITS.sequentialTransfersMinMembers) continue
    const gaps = run.slice(1).map((o, i) => gapMs(run[i], o) ?? 0)
    const recipient = run[0].to
    const parsed = parseEntityId(recipient)
    const s = session(view, book, {
      rule: RULES.sequentialTransfers,
      type: 'sequential-transfers-same-recipient',
      description: `${run.length} outgoing transfers to the same recipient in a row, each within ${MINUTES(LIMITS.sessionMaxGapMs)} minutes of the previous one. They may be parts of one payment or operation. The records do not show that.`,
      members: run.map((o) => o.id),
      support: [],
      contracts: [],
      links: run.slice(1).map((o, i) => ({ from: run[i].id, to: o.id, kind: 'same-recipient-consecutive', evidence: [{ entity: o.id, field: 'to', value: parsed && parsed.type === 'address' ? parsed.address : null }] })),
      timestamps: run,
      gaps,
      criteria: [
        criterion('same-wallet-and-network', 'required', true, 'All sent by the wallet on this network.'),
        criterion('same-recipient', 'required', true, 'Every transfer goes to the same address.'),
        criterion('consecutive-without-other-outgoing-transfers', 'required', true, 'No other outgoing transfer from the wallet lies between them.'),
        criterion('gaps-measured-and-within-limit', 'required', true, `Each gap is known and at most ${MINUTES(LIMITS.sessionMaxGapMs)} minutes.`),
        criterion('five-or-more-transfers', 'supporting', run.length >= 5, 'At least five transfers.'),
        criterion('shared-purpose-shown', 'unverifiable', false, 'No record shows the transfers belong to one operation.'),
      ],
      cap: 'low',
      epistemic: 'hypothesis',
      evidence: run.map((o) => ({ entity: o.id, field: 'to', value: parsed && parsed.type === 'address' ? parsed.address : null })),
      limitations: ['Repeated payments to one address are not proof of one operation.'],
      missing: ['Any record linking the transfers to one purpose'],
      attributes: { transfers: run.length, nativeTransfers: run.filter((o) => o.kind === 'native').length, tokenTransfers: run.filter((o) => o.kind === 'token').length },
    })
    if (s) out.push(s)
  }
  return out
}

export function detectSessionFindings(view: ContextView, book: EvidenceBook): SessionFinding[] {
  return [...approvalThenOperation(view, book), ...sequentialOperation(view, book), ...successiveContract(view, book), ...sequentialTransfers(view, book)]
}

/** The `ActivitySessionDetector` of the Context Engine contract. It returns the contract's shape plus the full finding. */
export const sessionDetector: ActivitySessionDetector & { detectSessions(context: WalletContext): SessionFinding[] } = {
  id: 'meridian.session-detector/1',
  detect(context) {
    return this.detectSessions(context).map((s) => ({ id: s.id, entries: s.members, basis: s.rule.id }))
  },
  detectSessions(context) {
    const view = buildView(context)
    return detectSessionFindings(view, new EvidenceBook(context))
  },
}
