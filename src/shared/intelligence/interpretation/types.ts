/**
 * The Interpretation Engine's output model.
 *
 * Every statement the engine makes is a `Finding`, and every finding says what kind of statement it is:
 *  - fact: read directly from the records (an address, a status, a method name, a transfer event, a count of records).
 *  - interpretation: a conclusion reached by a named rule from facts and relations. It can be wrong; it says how sure it is and why.
 *  - hypothesis: a possibility that no record confirms. It is never promoted to an interpretation by this engine.
 *
 * A finding never replaces a record. It points back at the records it rests on (`records`, `evidence`), names the rule that
 * produced it, and lists what is missing. Nothing here is a probability: a confidence `level` is derived from explicit criteria
 * (see confidence.ts) and the criteria are kept so anyone can check them.
 */
import type { EntityId } from '../ids.js'
import type { DataState } from '../types.js'

export const INTERPRETATION_SCHEMA = 'meridian.interpretation/1' as const

export type Epistemic = 'fact' | 'interpretation' | 'hypothesis'

export type FindingCategory = 'classification' | 'session' | 'pattern' | 'anomaly' | 'observation'

export type CriterionWeight = 'required' | 'supporting' | 'unverifiable'

/** One checkable condition behind a confidence level. `unverifiable` criteria can never be met from the records. */
export interface Criterion {
  id: string
  weight: CriterionWeight
  met: boolean
  detail: string
}

export type ConfidenceLevel = 'high' | 'medium' | 'low'

export interface Confidence {
  level: ConfidenceLevel
  criteria: Criterion[]
  /** Why the level is what it is, written from the criteria. */
  justification: string
}

/** A statement about one field of one record, with the value as the record holds it. */
export interface FindingEvidence {
  entity: EntityId
  field: string
  value: string | number | boolean | null
}

export interface RuleRef {
  id: string
  version: number
}

export type AttributeValue = string | number | boolean | null

export interface Finding {
  /** Stable: the same rule on the same subject gives the same id. */
  id: string
  epistemic: Epistemic
  category: FindingCategory
  /** A stable code, for example "approval", "session.approval-then-operation" or "pattern.repeated-contract-interaction". */
  type: string
  /** For developers and logs (English). Screens and the future AI write their own text from `type` and `attributes`. */
  description: string
  chain: EntityId
  wallet: EntityId
  /** Everything involved: wallet, transactions, events, contracts, tokens. */
  entities: EntityId[]
  /** The original records this rests on. */
  records: EntityId[]
  evidence: FindingEvidence[]
  rule: RuleRef
  /** Null for facts (they are not probabilistic) and for findings that state a lack of data. */
  confidence: Confidence | null
  /** What this finding does not establish. */
  limitations: string[]
  /** What would be needed to say more and is not in the records. */
  missing: string[]
  /** Plain values for consumers: counts, window, method, spender. Never free text from outside. */
  attributes: Record<string, AttributeValue>
}

/** A session candidate: a layer above the records. The records stay individually available and unchanged. */
export interface SessionFinding extends Finding {
  category: 'session'
  /** The transactions in the session, oldest first (the operations themselves). */
  members: EntityId[]
  /** Supporting transactions (for example an approval) that are linked to the operations. They are also in `members`. */
  support: EntityId[]
  /** Why each consecutive pair is linked. A session with no stated link is not a session. */
  links: Array<{ from: EntityId; to: EntityId; kind: string; evidence: FindingEvidence[] }>
  window: { first: string | null; last: string | null; maxGapSeconds: number | null }
  /** Contract ids involved. */
  contracts: EntityId[]
}

/** The minimum of an original record that a finding needs to stay auditable when the context is gone. */
export interface EvidenceRecord {
  entity: EntityId
  type: 'transaction' | 'event'
  hash: string
  logIndex: number | null
  blockNumber: number | null
  timestamp: string | null
  from: string | null
  to: string | null
  method: string | null
  status: string
  statusBasis: string
  /** Native value or token amount, exact. */
  amountRaw: string | null
  amountDecimals: number | null
  amountSymbol: string | null
  /** For events: the token entity. */
  token: EntityId | null
}

export type SampleQualityLevel = 'insufficient' | 'limited' | 'adequate'

export interface SampleQuality {
  level: SampleQualityLevel
  /** Transactions started by the wallet in the loaded history. */
  walletTransactions: number
  /** Of those, how many carry a usable timestamp. */
  timestamped: number
  events: number
  firstTimestamp: string | null
  lastTimestamp: string | null
  historyComplete: boolean
  /** The activity dataset state of the context. */
  activityState: DataState | null
  reasons: string[]
}

export interface InterpretationResult {
  schema: typeof INTERPRETATION_SCHEMA
  engine: { id: string; version: string }
  context: { id: string; generatedAt: string; chain: EntityId; wallet: EntityId }
  generatedAt: string
  sample: SampleQuality
  /** Every finding, in a fixed order: classifications (timeline order), sessions, patterns, anomalies, observations. */
  findings: Finding[]
  /** Minimal snapshots of every record the findings point at. */
  evidence: Record<string, EvidenceRecord>
  /** The rules that ran, with versions. */
  rules: RuleRef[]
  limitations: string[]
}
