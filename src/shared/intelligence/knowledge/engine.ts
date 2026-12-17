import { parseEntityId } from '../ids.js'
import type { ContextConsumer, EngineOutcome, WalletContext } from '../types.js'
import { interpretContext, readInterpretation } from '../interpretation/engine.js'
import { validateInterpretationResult } from '../interpretation/validate.js'
import { buildSnapshot, contentHashOf, contextFingerprint, knowledgeKey } from './build.js'
import * as q from './queries.js'
import type { FreshnessStatus, KnowledgeKey, KnowledgeRepository, StorageDescriptor, WalletKnowledge } from './types.js'

export const KNOWLEDGE_ENGINE = { id: 'meridian.knowledge-engine', version: '1.0.0' } as const

export type IngestOutcome =
  | { status: 'created' | 'updated'; knowledge: WalletKnowledge }
  /** Nothing new to store. `same-context`: the very same facts were processed again (no recomputation). `same-content`: the facts changed but the conclusions did not. */
  | { status: 'unchanged'; reason: 'same-context' | 'same-content'; knowledge: WalletKnowledge }
  | { status: 'rejected'; errors: string[] }
  | { status: 'conflict' }

export interface RefreshCheck {
  action: 'use' | 'refresh'
  reasons: Array<'missing' | 'stale' | 'invalidated'>
}

export interface KnowledgeEngineOptions {
  repository: KnowledgeRepository
  /** After this long without a confirming context, knowledge is "stale". Default five minutes, like the server cache. */
  staleAfterMs?: number
  now?: () => number
}

/** A snapshot with the standard questions bound to it. */
export interface KnowledgeView {
  knowledge: WalletKnowledge
  freshness: FreshnessStatus
  activities: (filter?: Parameters<typeof q.activities>[2]) => ReturnType<typeof q.activities>
  contractsByFrequency: (options?: { limit?: number; minInteractions?: number }) => ReturnType<typeof q.contractsByFrequency>
  sessions: (filter?: { epistemic?: 'interpretation' | 'hypothesis'; limit?: number }) => ReturnType<typeof q.sessions>
  patterns: (limit?: number) => ReturnType<typeof q.patterns>
  anomalies: (limit?: number) => ReturnType<typeof q.anomalies>
  wellSupported: (limit?: number) => ReturnType<typeof q.wellSupported>
  hypotheses: (limit?: number) => ReturnType<typeof q.hypotheses>
  incomplete: () => ReturnType<typeof q.incomplete>
  relatedTo: (entity: string, limit?: number) => ReturnType<typeof q.relatedTo>
  evidenceFor: (findingId: string) => ReturnType<typeof q.evidenceFor>
}

/**
 * The Knowledge Engine. It organises what the Interpretation Engine concluded, answers structured questions about it, and keeps
 * track of when it is out of date. It reads a `WalletContext`; it never calls a source. It stores through a repository port,
 * so persistence can change later without changing it.
 *
 * Reprocessing the same context does nothing: the context fingerprint is compared first, and the revision only moves when the
 * conclusions really change. Nothing here claims durability: see `storage`.
 */
export function createKnowledgeEngine(options: KnowledgeEngineOptions): ContextConsumer<WalletKnowledge> & {
  readonly storage: StorageDescriptor
  ingest(context: WalletContext, opts?: { force?: boolean }): Promise<IngestOutcome>
  get(key: KnowledgeKey): Promise<WalletKnowledge | null>
  view(key: KnowledgeKey): Promise<KnowledgeView | null>
  check(key: KnowledgeKey): Promise<RefreshCheck>
  invalidate(key: KnowledgeKey, reason: string): Promise<boolean>
} {
  const repo = options.repository
  const now = options.now ?? Date.now
  const staleAfterMs = options.staleAfterMs ?? 300_000

  async function ingest(context: WalletContext, opts: { force?: boolean } = {}): Promise<IngestOutcome> {
    const wallet = parseEntityId(context.wallet.id)
    if (!wallet || wallet.type !== 'address' || wallet.caip2 !== context.chain.caip2) return { status: 'rejected', errors: ['the wallet id does not belong to the context network'] }
    const key = knowledgeKey(context.wallet.id)
    const fp = contextFingerprint(context)
    for (let attempt = 0; attempt < 2; attempt++) {
      const existing = await repo.get(key)
      const at = new Date(now()).toISOString()
      if (existing && !existing.invalidated && !opts.force && existing.source.fingerprint === fp) {
        // The same facts again: confirm, do not recompute and do not create a revision.
        const touched: WalletKnowledge = { ...existing, confirmedAt: at, source: { ...existing.source, contextGeneratedAt: context.generatedAt, contextId: context.id } }
        if ((await repo.put(touched, existing.revision)) === 'stored') return { status: 'unchanged', reason: 'same-context', knowledge: touched }
        continue
      }
      const result = readInterpretation(context) ?? interpretContext(context, { now })
      const checked = validateInterpretationResult(result)
      if (!checked.ok) return { status: 'rejected', errors: checked.errors }
      const contentHash = contentHashOf(result.findings)
      const snapshot = buildSnapshot({ ctx: context, result, existing, now: now(), staleAfterMs, fingerprint: fp, contentHash })
      if ((await repo.put(snapshot, existing?.revision ?? null)) !== 'stored') continue
      if (!existing) return { status: 'created', knowledge: snapshot }
      return existing.contentHash === contentHash ? { status: 'unchanged', reason: 'same-content', knowledge: snapshot } : { status: 'updated', knowledge: snapshot }
    }
    return { status: 'conflict' }
  }

  async function get(key: KnowledgeKey) {
    return repo.get(key)
  }

  async function view(key: KnowledgeKey): Promise<KnowledgeView | null> {
    const k = await repo.get(key)
    if (!k) return null
    const t = now()
    return {
      knowledge: k,
      freshness: q.freshnessOf(k, t),
      activities: (filter) => q.activities(k, t, filter),
      contractsByFrequency: (o) => q.contractsByFrequency(k, t, o),
      sessions: (f) => q.sessions(k, t, f),
      patterns: (l) => q.patterns(k, t, l),
      anomalies: (l) => q.anomalies(k, t, l),
      wellSupported: (l) => q.wellSupported(k, t, l),
      hypotheses: (l) => q.hypotheses(k, t, l),
      incomplete: () => q.incomplete(k, t),
      relatedTo: (e, l) => q.relatedTo(k, t, e, l),
      evidenceFor: (id) => q.evidenceFor(k, id),
    }
  }

  async function check(key: KnowledgeKey): Promise<RefreshCheck> {
    const k = await repo.get(key)
    if (!k) return { action: 'refresh', reasons: ['missing'] }
    const status = q.freshnessOf(k, now())
    return status === 'fresh' ? { action: 'use', reasons: [] } : { action: 'refresh', reasons: [status] }
  }

  return {
    id: KNOWLEDGE_ENGINE.id,
    version: KNOWLEDGE_ENGINE.version,
    storage: repo.storage,
    ingest,
    get,
    view,
    check,
    invalidate: (key, reason) => repo.markInvalid(key, { reason, at: new Date(now()).toISOString() }),
    async consume(context): Promise<EngineOutcome<WalletKnowledge>> {
      const provenance = [context.provenance.activity, context.provenance.tokens, context.provenance.nativeBalance].filter((p): p is NonNullable<typeof p> => p !== null)
      const outcome = await ingest(context)
      if (outcome.status === 'rejected') return { status: 'error', error: { code: 'knowledge_rejected', message: outcome.errors.join('; ') }, provenance }
      if (outcome.status === 'conflict') return { status: 'error', error: { code: 'knowledge_conflict', message: 'The knowledge changed while it was being updated. Try again.' }, provenance }
      const degraded = context.provenance.overall === 'unavailable' || context.provenance.overall === 'stale' || context.provenance.overall === 'partial'
      const evidence = [...new Set(Object.values(outcome.knowledge.findings).flatMap((r) => r.finding.records))].map((entity) => ({ entity }))
      return { status: Object.keys(outcome.knowledge.findings).length === 0 ? 'empty' : degraded ? 'partial' : 'ok', value: outcome.knowledge, evidence, provenance }
    },
  }
}
