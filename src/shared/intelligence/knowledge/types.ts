/**
 * The Knowledge Engine's model: what the Interpretation Engine concluded about one wallet on one network, organised so it can
 * be queried and audited, and kept apart from the records it rests on.
 *
 * Three kinds of information are kept apart, and each says which it is:
 *  - persisted: stored durably and shared across instances. NOTHING in this version is persisted. The class exists so the
 *    contract does not change when a durable repository is approved.
 *  - cached: a snapshot held by a repository for reuse. In this version the repository is process memory: it is lost on a cold
 *    start, it is not shared between server instances, and it can be rebuilt from the context at any time.
 *  - computed: a query result or an interpretation produced on demand. It is never stored.
 * Nothing here is "global memory". A snapshot belongs to one wallet on one network.
 */
import type { EntityId } from '../ids.js'
import type { Conflict, DataState, Gap } from '../types.js'
import type { EvidenceRecord, Finding, SampleQuality } from '../interpretation/types.js'

export const KNOWLEDGE_SCHEMA = 'meridian.knowledge/1' as const

export type StorageClass = 'persisted' | 'cached' | 'computed'

export type KnowledgeKey = string

export interface FindingRecord {
  finding: Finding
  /** The first revision in which this finding existed. */
  firstSeenRevision: number
  /** The latest revision that still produced it. */
  lastSeenRevision: number
}

/** A finding that an earlier revision produced and the latest does not. It is kept (briefly) so changes can be audited. */
export interface RetiredFinding {
  id: string
  type: string
  epistemic: Finding['epistemic']
  retiredAtRevision: number
  reason: 'not-reproduced'
}

/** What is known about a contract from this wallet's own activity. It is not a statement about the contract itself. */
export interface ContractKnowledge {
  id: EntityId
  address: string
  roles: Array<'call-target' | 'token'>
  /** Always "unverified": Meridian does not read or verify contracts. */
  identity: 'unverified'
  /** Always null: nothing in the records names a protocol, so none is claimed. */
  protocol: null
  /** Transactions of this wallet that targeted the contract. */
  interactions: number
  failedInteractions: number
  /** Method name -> number of calls ("" for calls with no decoded method). */
  methods: Record<string, number>
  firstInteraction: string | null
  lastInteraction: string | null
  /** Calls per UTC day ("YYYY-MM-DD") among the loaded calls. Only calls with a timestamp are counted. */
  byDay: Record<string, number>
  /** Session findings that involve the contract. */
  sessions: string[]
  /** The transaction records, newest first (at most 100). */
  records: EntityId[]
}

export interface Invalidation {
  reason: string
  at: string
}

export interface WalletKnowledge {
  schema: typeof KNOWLEDGE_SCHEMA
  key: KnowledgeKey
  chain: { id: EntityId; key: string; caip2: string; name: string }
  wallet: { id: EntityId; address: string }
  /** Increases only when the CONTENT (the findings) changes. Reprocessing the same context never creates a new revision. */
  revision: number
  /** Fingerprint of the findings. Equal fingerprints mean equal content. */
  contentHash: string
  createdAt: string
  /** When the content last changed. */
  updatedAt: string
  /** When a context last confirmed this content. Freshness is measured from here. */
  confirmedAt: string
  staleAfterMs: number
  invalidated: Invalidation | null
  /** How this snapshot is held. "cached" in this version. */
  storage: StorageClass
  source: {
    contextId: string
    contextGeneratedAt: string
    /** Fingerprint of the context facts the findings were computed from. */
    fingerprint: string
    overall: DataState
    activityState: DataState | null
    interpretation: { engine: string; version: string; schema: string }
  }
  sample: SampleQuality
  findings: Record<string, FindingRecord>
  retired: RetiredFinding[]
  contracts: Record<string, ContractKnowledge>
  /** Minimal snapshots of the original records the findings point at. */
  evidence: Record<string, EvidenceRecord>
  gaps: Gap[]
  conflicts: Conflict[]
  limitations: string[]
}

export type FreshnessStatus = 'fresh' | 'stale' | 'invalidated'

export interface StorageDescriptor {
  class: Exclude<StorageClass, 'computed'>
  /** Survives a restart of the server. */
  durable: boolean
  /** Visible to every server instance. */
  shared: boolean
  scope: 'process' | 'shared'
  note: string
}

export type PutOutcome = 'stored' | 'conflict'

/**
 * Where snapshots live. The Knowledge Engine only talks to this port, so a durable and shared repository can replace the
 * in-memory one without touching the engine or its queries. `put` is optimistic: it succeeds only if the stored revision is
 * the one the caller read.
 */
export interface KnowledgeRepository {
  readonly storage: StorageDescriptor
  get(key: KnowledgeKey): Promise<WalletKnowledge | null>
  put(snapshot: WalletKnowledge, expectedRevision: number | null): Promise<PutOutcome>
  markInvalid(key: KnowledgeKey, invalidation: Invalidation): Promise<boolean>
  keys(): Promise<KnowledgeKey[]>
  remove(key: KnowledgeKey): Promise<boolean>
}

export interface QueryResult<T> {
  items: T[]
  total: number
  truncated: boolean
  freshness: FreshnessStatus
  /** What a reader must keep in mind: stale, partial history, small sample, unresolved conflicts. */
  caveats: string[]
}
