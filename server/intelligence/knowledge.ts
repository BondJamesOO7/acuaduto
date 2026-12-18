import { entityId } from '../../src/shared/intelligence/ids.js'
import { lookupActiveChain } from '../../src/shared/intelligence/chain.js'
import { createInterpretationEnricher } from '../../src/shared/intelligence/interpretation/engine.js'
import { createKnowledgeEngine } from '../../src/shared/intelligence/knowledge/engine.js'
import type { IngestOutcome, KnowledgeView } from '../../src/shared/intelligence/knowledge/engine.js'
import { knowledgeKey } from '../../src/shared/intelligence/knowledge/build.js'
import { InMemoryKnowledgeRepository } from '../../src/shared/intelligence/knowledge/repository.js'
import { parseAddress } from '../../src/shared/address.js'
import { EngineError } from '../engine/errors.js'
import type { DataLayer } from './dataLayer.js'
import { getWalletContext, sharedDataLayer } from './runtime.js'

export type KnowledgeEngine = ReturnType<typeof createKnowledgeEngine>

export interface KnowledgeRequest {
  chain: string | number
  address: string
  /** Recompute even when the stored knowledge is fresh. */
  refresh?: boolean
}

export interface KnowledgeResult {
  /** "stored": answered from the knowledge already held, with no read of any source. "computed": the sources were read. */
  origin: 'stored' | 'computed'
  ingest: IngestOutcome | null
  view: KnowledgeView | null
  /**
   * Set when the activity could not be read this time. Nothing was stored: an unreadable source must never replace good
   * knowledge with "no activity". `view` is then the knowledge held before (older), or null when there is none.
   */
  degraded?: 'activity-unavailable'
}

/**
 * Knowledge for a wallet. If the stored knowledge is fresh it is returned as it is and NO source is read (no RPC, no indexer
 * call). Otherwise the data layer builds a context (through the shared engine, so its cache and rate limits apply), the
 * interpretation is added through the enricher, and the knowledge is updated. Only the first page of activity is covered.
 */
export function createKnowledgeService(deps: { layer: DataLayer; engine: KnowledgeEngine }) {
  const resolve = (request: KnowledgeRequest) => {
    const chain = lookupActiveChain(request.chain)
    if (!chain.ok) throw new EngineError('unsupported_chain')
    const address = parseAddress(request.address)
    if (!address) throw new EngineError('invalid_address')
    return { chain: chain.chain, address, wallet: entityId.address(chain.chain.caip2, address) }
  }
  return {
    async get(request: KnowledgeRequest): Promise<KnowledgeResult> {
      const { address, wallet } = resolve(request)
      const key = knowledgeKey(wallet)
      if (!request.refresh && (await deps.engine.check(key)).action === 'use') return { origin: 'stored', ingest: null, view: await deps.engine.view(key) }
      const context = await getWalletContext(deps.layer, { chain: request.chain, address, refresh: request.refresh }, { enrichers: [createInterpretationEnricher()] })
      if (context.provenance.activity?.state === 'unavailable') return { origin: 'stored', ingest: null, view: await deps.engine.view(key), degraded: 'activity-unavailable' }
      const ingest = await deps.engine.ingest(context, { force: request.refresh })
      return { origin: 'computed', ingest, view: await deps.engine.view(key) }
    },
    /** Marks the knowledge as out of date and drops the cached readings of the wallet, so the next call reads the sources again. */
    async invalidate(request: KnowledgeRequest, reason: string): Promise<boolean> {
      const { chain, address, wallet } = resolve(request)
      deps.layer.invalidateWallet(chain.key, address)
      return deps.engine.invalidate(knowledgeKey(wallet), reason)
    },
  }
}

let sharedEngine: KnowledgeEngine | null = null
/** The knowledge of this server instance: process memory only (see the repository's `storage`). */
export function sharedKnowledgeEngine(): KnowledgeEngine {
  sharedEngine ??= createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository() })
  return sharedEngine
}

export function sharedKnowledgeService() {
  return createKnowledgeService({ layer: sharedDataLayer(), engine: sharedKnowledgeEngine() })
}
