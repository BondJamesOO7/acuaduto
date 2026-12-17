/**
 * The canonical data model of the Intelligence Core, and the contracts between its layers.
 *
 *   adapters (RPC, Blockscout)   know the outside sources
 *     -> Data Intelligence Layer normalizes, validates and records provenance      (server/intelligence)
 *     -> Context Engine relates entities and finds gaps and conflicts              (src/shared/intelligence/context.ts)
 *     -> later engines (interpretation, knowledge, reasoning) and an API consume the context
 *     -> the interface only consumes services; it never calls a source
 *
 * Rules for every type here:
 *  - A value the source did not give is `null`. An amount of zero is `"0"`. They are never mixed up.
 *  - Amounts are raw integer strings plus decimals, never numbers. Nothing is rounded.
 *  - Hashes, log indexes, block numbers and cursors are kept exactly as the source gave them.
 *  - Token name, symbol and decimals are claims made by the token's creator: `identity` is always "unverified".
 *  - Nothing here depends on a provider. A provider only appears as a `SourceRef` id.
 */
import type { EntityId } from './ids.js'

export const DATA_SCHEMA = 'meridian.data/1' as const
export const CONTEXT_SCHEMA = 'meridian.context/1' as const

/* ----- sources and provenance ----- */

/** What a source can be asked for. A source is chosen per capability and chain, never by the domain code. */
export type Capability = 'native-balance' | 'token-holdings' | 'account-transactions' | 'token-transfers'

export interface SourceRef {
  /** Stable id of the source, for example "rpc" or "blockscout". */
  id: string
  capability: Capability
}

/**
 * The state of a dataset. Precedence when several apply: unavailable, stale, partial, unverified, complete.
 *  - complete: everything that was asked for is here and fresh.
 *  - partial: something is known to be missing (more pages exist, one source failed).
 *  - stale: the last update failed; this is the last good reading.
 *  - unavailable: the source could not answer. This is NOT "no activity".
 *  - unverified: complete, but it rests on claims nobody verified (token names, symbols, decimals).
 */
export type DataState = 'complete' | 'partial' | 'stale' | 'unavailable' | 'unverified'

export type WarningCode =
  | 'history-incomplete'
  | 'indexer-may-lag'
  | 'section-failed'
  | 'stale-reading'
  | 'metadata-unverified'
  | 'records-dropped'
  | 'partial-source'

export interface DataWarning {
  code: WarningCode
  /** For logs and developers (English). Screens write their own text. */
  detail: string
}

export interface Provenance {
  sources: SourceRef[]
  /** The network that was queried. */
  chain: EntityId
  /** The entity the data is about (a wallet), or null. */
  subject: EntityId | null
  /** When the source was read (the last good reading for stale data). Null when the layer cannot know it. */
  retrievedAt: string | null
  /** "direct": a value the source reported. "derived": computed here from source values. */
  derivation: 'direct' | 'derived'
  state: DataState
  warnings: DataWarning[]
  /** Whether the answer came from the server cache. Null when unknown. */
  cached: boolean | null
}

export type FailureCode = 'provider_timeout' | 'provider_rate_limited' | 'provider_blocked' | 'provider_unavailable' | 'provider_bad_response' | 'provider_disabled' | 'internal_error'

/**
 * The four outcomes a consumer must tell apart:
 *  - ok: all that was asked for is here.
 *  - empty: the source answered and there is nothing (a real "no tokens"). `data` is the empty shape.
 *  - partial: some of it is here and something is known to be missing. See `provenance.warnings`.
 *  - error: nothing is here because the source failed. Never to be shown as "no activity".
 */
export type DataResult<T> =
  | { status: 'ok'; data: T; provenance: Provenance }
  | { status: 'empty'; data: T; provenance: Provenance }
  | { status: 'partial'; data: T; provenance: Provenance }
  | { status: 'error'; error: { code: FailureCode; message: string }; provenance: Provenance }

/* ----- canonical entities ----- */

/** An exact amount. `decimals` is null when the source gave none, and then no decimal text can be made. */
export interface Amount {
  raw: string
  decimals: number | null
  symbol: string | null
  /** The asset: a `native:` or `token:` id. */
  asset: EntityId
}

/** An address as the source wrote it, with its stable id. */
export interface Party {
  id: EntityId
  address: string
}

export interface BlockRef {
  id: EntityId
  number: number
}

export type TxStatus = 'success' | 'failed' | 'pending' | 'unknown'
export type StatusBasis = 'indexer' | 'event'

export interface CanonicalTransaction {
  id: EntityId
  chain: EntityId
  hash: string
  block: BlockRef | null
  /** The block time reported by the source. The indexing time is not reported. */
  timestamp: string | null
  from: Party | null
  to: Party | null
  /** What the indexer says the recipient is. "contract" only when it marked the call as a contract call or creation. */
  toKind: 'contract' | 'account' | 'unknown'
  /** The native value moved, or null when the source reported none. "0" is a reported zero. */
  value: Amount | null
  method: string | null
  kind: 'native-transfer' | 'contract-call' | 'contract-creation' | 'unknown'
  status: TxStatus
  statusBasis: StatusBasis
  statusDetail: string | null
  /** From a decoded approve(address,uint256) only. */
  approval: { spender: Party; kind: 'amount' | 'token-id'; raw: string } | null
}

export interface CanonicalEvent {
  id: EntityId
  chain: EntityId
  /** The transaction this event belongs to, by hash. The transaction record may not be loaded. */
  transaction: EntityId
  hash: string
  logIndex: number
  type: 'erc20-transfer'
  token: EntityId
  from: Party | null
  to: Party | null
  amount: Amount
  block: BlockRef | null
  timestamp: string | null
  status: TxStatus
  statusBasis: StatusBasis
  method: string | null
}

export interface CanonicalToken {
  id: EntityId
  chain: EntityId
  contract: Party
  standard: 'ERC-20'
  name: string | null
  symbol: string | null
  decimals: number | null
  logoUrl: string | null
  /** Always "unverified": name, symbol and decimals are set by whoever created the token. */
  identity: 'unverified'
  flags: Array<'missing-metadata' | 'possible-spam'>
}

export interface CanonicalBalance {
  id: EntityId
  owner: Party
  amount: Amount
  /** When this balance was read. */
  observedAt: string | null
}

/* ----- datasets (output of the Data Intelligence Layer) ----- */

export interface TokenHoldingsData {
  holdings: CanonicalBalance[]
  tokens: CanonicalToken[]
  nextCursor: string | null
  dropped: number
}

export interface ActivityDatasetData {
  transactions: CanonicalTransaction[]
  events: CanonicalEvent[]
  /** Every transaction and event id in the order the source returned them (newest first). */
  order: EntityId[]
  nextCursor: string | null
  dropped: number
}

export interface WalletDataSet {
  schema: typeof DATA_SCHEMA
  chain: { id: EntityId; key: string; caip2: string; name: string }
  wallet: Party
  requestedAt: string
  nativeBalance: DataResult<CanonicalBalance> | null
  tokens: DataResult<TokenHoldingsData> | null
  activity: DataResult<ActivityDatasetData> | null
}

/* ----- context (output of the Context Engine) ----- */

export interface Evidence {
  source: SourceRef
  /** The fields of the records that justify the relation. */
  fields: Record<string, string | number | null>
}

export type RelationType = 'event-in-transaction' | 'event-of-token' | 'transaction-targets-contract' | 'wallet-initiated-transaction' | 'wallet-party-to-event' | 'wallet-holds-token'

export interface Relation {
  id: string
  type: RelationType
  from: EntityId
  to: EntityId
  /** False when the target entity is referenced but not loaded (for example the transaction of an event). */
  resolved: boolean
  evidence: Evidence[]
}

export interface ContractEntity {
  id: EntityId
  address: Party
  roles: Array<'call-target' | 'token'>
  /** Always "unverified": Meridian does not read or verify contracts. */
  identity: 'unverified'
}

/** Identifiers that a later session detector can use. They carry no interpretation. */
export interface SessionAnchor {
  /** Position of the entry in the timeline. */
  sequence: number
  /** Ordinal of the transaction among the distinct transactions of the timeline, in timeline order. */
  transactionOrdinal: number
  /** The contract or account the transaction or event is aimed at, when known. */
  counterparty: EntityId | null
  methodName: string | null
}

export interface TimelineEntry {
  position: number
  id: EntityId
  type: 'transaction' | 'event'
  transaction: EntityId
  hash: string
  logIndex: number | null
  blockNumber: number | null
  timestamp: string | null
  anchor: SessionAnchor
}

export type GapCode =
  | 'history-incomplete'
  | 'indexer-may-lag'
  | 'section-unavailable'
  | 'stale-reading'
  | 'event-transaction-not-loaded'
  | 'token-metadata-unverified'
  | 'token-metadata-missing'
  | 'records-dropped'
  | 'enricher-skipped'

export interface Gap {
  code: GapCode
  scope: 'nativeBalance' | 'tokens' | 'activity' | 'context'
  subjects: EntityId[]
  detail: string
}

export interface ConflictCandidate {
  value: string | number | null
  origin: SourceRef
  /** How the source stated it, for example "token holdings list" or "transfer event". */
  observedAs: string
}

/** Two sources (or two parts of one source) disagree. Both values are kept; nothing is chosen. */
export interface Conflict {
  id: string
  subject: EntityId
  field: string
  candidates: ConflictCandidate[]
  resolution: 'unresolved'
}

export interface RejectedRecord {
  id: string
  reason: 'other-network' | 'wallet-not-party' | 'invalid-id'
  detail: string
}

/**
 * Where activity sessions will plug in. In this version nothing is evaluated: transactions are never grouped, merged or
 * dropped because they look alike or happen in the same minute.
 */
export interface SessionSlot {
  status: 'not-evaluated'
  sessions: []
}

export interface WalletContext {
  schema: typeof CONTEXT_SCHEMA
  id: string
  generatedAt: string
  chain: { id: EntityId; key: string; caip2: string; name: string }
  wallet: Party
  entities: {
    transactions: Record<string, CanonicalTransaction>
    events: Record<string, CanonicalEvent>
    tokens: Record<string, CanonicalToken>
    contracts: Record<string, ContractEntity>
    balances: CanonicalBalance[]
  }
  /** Which sources observed each entity (provenance per entity). */
  entitySources: Record<string, SourceRef[]>
  /** For each transaction, the ids of its events in the order of their log index. A transaction without loaded events has none. */
  transactionEvents: Record<string, EntityId[]>
  relations: Relation[]
  /** In the order the source returned the rows (newest first). Never re-sorted, never merged. */
  timeline: TimelineEntry[]
  gaps: Gap[]
  conflicts: Conflict[]
  rejected: RejectedRecord[]
  provenance: {
    nativeBalance: Provenance | null
    tokens: Provenance | null
    activity: Provenance | null
    overall: DataState
  }
  sessions: SessionSlot
  /** Namespaced additions by later engines. Core fields are never changed by them. */
  extensions: Record<string, unknown>
}

/* ----- contracts for the next engines (types only; nothing implements them yet) ----- */

export interface EngineEvidenceRef {
  entity: EntityId
  field?: string
}

/** What every later engine returns: a value, where it came from, and the evidence it rests on. */
export type EngineOutcome<T> =
  | { status: 'ok' | 'partial' | 'empty'; value: T; evidence: EngineEvidenceRef[]; provenance: Provenance[] }
  | { status: 'error'; error: { code: string; message: string }; provenance: Provenance[] }

/** An engine that reads a wallet context. Interpretation, knowledge and reasoning engines will implement this. */
export interface ContextConsumer<TOut> {
  readonly id: string
  readonly version: string
  consume(context: WalletContext): Promise<EngineOutcome<TOut>>
}

/** A hook that adds a namespaced block to `context.extensions`. It can never change the core fields. */
export interface ContextEnricher {
  readonly id: string
  /** The key under `extensions`. Must be unique and may not collide with another enricher. */
  readonly namespace: string
  enrich(context: Readonly<WalletContext>): unknown
}

/** The extension point for activity sessions (several related transactions). Not implemented in this version. */
export interface ActivitySessionDetector {
  readonly id: string
  detect(context: Readonly<WalletContext>): Array<{ id: string; entries: EntityId[]; basis: string }>
}
