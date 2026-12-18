/**
 * The contracts of the Intelligence API. Every module of the product (Dashboard, Wallets, Projects, Alerts, Discover,
 * Assistant) reads these shapes and nothing else, so one finding looks the same wherever it is opened: same id, same
 * description, same confidence, same evidence, same limits.
 *
 * What the numbers mean: the knowledge behind them covers the LOADED activity only (at most `MAX_ACTIVITIES` records: up to 50
 * transactions and 50 token transfers of the first page of the indexer). It is not the full history of the wallet.
 */
import type { EntityId } from '../ids.js'
import type { DataState } from '../types.js'
import type { AttributeValue, Epistemic, EvidenceRecord, FindingCategory, FindingEvidence, RuleRef, SampleQualityLevel } from '../interpretation/types.js'
import type { FreshnessStatus } from '../knowledge/types.js'
import type { ReasoningResult } from '../reasoning/types.js'

export const API_SCHEMA = 'meridian.api/1' as const
/** The most records the current knowledge covers (first page of transactions plus first page of token transfers). */
export const MAX_ACTIVITIES = 100

export type ApiErrorCode =
  | 'invalid_address'
  | 'unsupported_chain'
  | 'invalid_parameter'
  | 'method_not_allowed'
  | 'unsupported_media_type'
  | 'payload_too_large'
  | 'rate_limited'
  | 'not_found'
  | 'stale_cursor'
  | 'sources_unavailable'
  | 'knowledge_unavailable'
  | 'internal_error'

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string }
}

export interface PartialNote {
  section: 'nativeBalance' | 'tokens' | 'activity' | 'context'
  /** "unavailable" (the source failed), "refresh-failed" (the last update failed, older knowledge is shown), "stale-reading". */
  code: 'unavailable' | 'refresh-failed' | 'stale-reading' | 'history-incomplete'
}

export interface ApiMeta {
  schema: typeof API_SCHEMA
  subject: { chain: string; caip2: string; network: string; wallet: string; address: string }
  /** "stored": answered from knowledge already held, no source was read. "computed": the sources were read for this request. */
  origin: 'stored' | 'computed'
  /** When a context last confirmed this knowledge. Not "live": nothing here updates by itself. */
  analyzedAt: string
  /** When the conclusions last changed. */
  contentUpdatedAt: string
  revision: number
  freshness: FreshnessStatus
  coverage: {
    /** Transaction and transfer records analysed. */
    activities: number
    maxActivities: typeof MAX_ACTIVITIES
    historyComplete: boolean
    sample: SampleQualityLevel
    dataState: DataState
    note: string
  }
  limitations: string[]
  partial: PartialNote[]
  /** How this is held. The knowledge is a cache in the memory of one server instance, not durable and not shared. */
  storage: { class: 'cached'; durable: false; shared: false }
  generatedAt: string
}

export interface ApiOk<T> {
  data: T
  meta: ApiMeta
}

/** One finding as every module sees it. */
export interface FindingView {
  id: string
  epistemic: Epistemic
  category: FindingCategory
  type: string
  /** Developer text in English. Screens write their own text from `type` and `attributes`. */
  description: string
  rule: RuleRef
  confidence: { level: 'high' | 'medium' | 'low'; justification: string; unmet: string[] } | null
  records: EntityId[]
  entities: EntityId[]
  limitations: string[]
  missing: string[]
  attributes: Record<string, AttributeValue>
  firstSeenRevision: number
  lastSeenRevision: number
  /** The latest timestamp among the records it rests on, when known. */
  lastActivityAt: string | null
  /** Set on the finding shown for a group of near-identical ones. Every member keeps its own id, records and evidence. */
  consolidation?: { size: number; ids: string[]; records: number }
  /** Set on a finding that is shown inside another one's group (the id of that finding). It is still available by id. */
  consolidatedInto?: string
  /** Sessions only. */
  session?: { members: EntityId[]; support: EntityId[]; links: Array<{ from: EntityId; to: EntityId; kind: string }>; window: { first: string | null; last: string | null; maxGapSeconds: number | null }; contracts: EntityId[] }
}

/** The reading of one record, compact, for rows of activity. The full finding is one request away. */
export interface RecordReading {
  finding: string
  type: string
  epistemic: Epistemic
  level: 'high' | 'medium' | 'low' | null
  method: string | null
}

export interface ContractView {
  id: EntityId
  address: string
  roles: Array<'call-target' | 'token'>
  /** Always "unknown": Meridian does not identify contracts or protocols. */
  identity: 'unknown'
  interactions: number
  failedInteractions: number
  methods: Record<string, number>
  firstInteraction: string | null
  lastInteraction: string | null
  /** Session findings that involve it. */
  sessions: string[]
  /** Pattern findings about it (repeated interaction). */
  findings: string[]
  /** Transaction records, newest first. */
  records: EntityId[]
  /** Calls per UTC day, only when there is enough dated history to say anything about change over time. */
  evolution: { byDay: Array<{ day: string; calls: number }> } | { unavailable: 'too-few-calls' | 'too-short-history' }
  explorerUrl: string | null
}

export type AlertKind = 'unusual-activity' | 'change-in-behavior' | 'change-in-frequency'
export type AlertState = 'first-analysis' | 'new' | 'known' | 'resolved'

export interface AlertView {
  /** Stable: the same finding always gives the same alert id. */
  id: string
  findingId: string
  type: string
  kind: AlertKind
  state: AlertState
  epistemic: Epistemic
  level: 'high' | 'medium' | 'low' | null
  firstSeenRevision: number
  lastSeenRevision: number
  /** Only for resolved alerts: the revision in which the finding was no longer reproduced. */
  resolvedAtRevision: number | null
  observedAt: string | null
  /** Plain values and the records behind it; the screen writes the sentences. */
  attributes: Record<string, AttributeValue>
  records: EntityId[]
  limitations: string[]
  missing: string[]
}

export type DiscoveryKind = 'pattern' | 'relation' | 'sequence' | 'change'

export interface DiscoveryView {
  id: string
  findingId: string
  type: string
  kind: DiscoveryKind
  epistemic: Epistemic
  level: 'high' | 'medium' | 'low' | null
  /** Where it comes from: the rule that produced the finding. */
  origin: RuleRef
  recordCount: number
  recency: string | null
  attributes: Record<string, AttributeValue>
}

export interface OverviewData {
  counts: { findings: number; facts: number; interpretations: number; hypotheses: number; sessions: number; patterns: number; anomalies: number; alerts: number; discoveries: number; consolidated: number }
  /** Counts of the loaded records, from the activity summary fact (null when there is none). */
  summary: { transactions: number; events: number; walletTransactions: number; failed: number; firstTimestamp: string | null; lastTimestamp: string | null; activeDays: number } | null
  /** Every finding that is not a per-record classification, in a fixed order. Classifications are in `readings`. */
  findings: FindingView[]
  /** One reading per activity record, by entity id (tx:... or event:...). */
  readings: Record<string, RecordReading>
  contracts: ContractView[]
  alerts: AlertView[]
  discoveries: DiscoveryView[]
  /** Why alerts or discoveries are empty, when that is a matter of data and not of luck. */
  notes: { alerts: 'ok' | 'sample-insufficient'; discoveries: 'ok' | 'sample-insufficient' }
}

export interface FindingDetail {
  finding: FindingView
  /** The checks behind the confidence, or empty for a fact. */
  criteria: Array<{ id: string; weight: string; met: boolean; detail: string }>
  evidence: FindingEvidence[]
  /** Minimal snapshots of the original records, with the explorer link of each transaction. */
  records: Array<EvidenceRecord & { explorerUrl: string | null }>
  /** Records the finding points at whose snapshot is not held. */
  unavailable: EntityId[]
  /** Other findings that rest on any of the same records. */
  related: Array<{ id: string; type: string; epistemic: Epistemic }>
  alertId: string | null
  discoveryId: string | null
}

export interface FindingsPage {
  items: FindingView[]
  total: number
  nextCursor: string | null
}

export type KnowledgeQueryName = 'contracts' | 'activities' | 'sessions' | 'patterns' | 'anomalies' | 'hypotheses' | 'supported' | 'incomplete' | 'alerts' | 'discoveries'

export interface StatusData {
  schema: typeof API_SCHEMA
  chains: Array<{ key: string; name: string; active: true }>
  sources: Array<{ id: string; label: string; kind: 'rpc' | 'indexer'; enabled: boolean; capabilities: string[] }>
  knowledge: { storage: 'process-memory'; durable: false; shared: false; coverageLimit: number; note: string }
  reasoning: {
    /** Deterministic answers: always available. */
    deterministic: true
    /** Generative reasoning: whether it can be used by THIS request. A provider can be configured and still be refused. */
    generative: { available: boolean; reason: 'available' | 'not-configured' | 'disabled' | 'unauthorized' }
  }
  persistence: { conversations: 'none'; alertsHistory: 'in-memory-only'; note: string }
  limits: { readPerMinute: number; askPerMinute: number; questionMaxChars: number }
  time: string
}

export interface AskData {
  result: ReasoningResult
}

export interface KnowledgeQueryData {
  query: KnowledgeQueryName
  /** The items of the query: findings, contracts, alerts, discoveries or the incomplete report, by `query`. */
  items: unknown[]
  total: number
  truncated: boolean
  caveats: string[]
}
