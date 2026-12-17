import { lookupActiveChain } from '../../src/shared/intelligence/chain.js'
import { entityId } from '../../src/shared/intelligence/ids.js'
import { toAiReadyInput } from '../../src/shared/intelligence/knowledge/ai.js'
import { ReasoningError } from '../../src/shared/intelligence/reasoning/types.js'
import type { ReasoningRequest, ReasoningResult } from '../../src/shared/intelligence/reasoning/types.js'
import { parseAddress } from '../../src/shared/address.js'
import { EngineError } from '../engine/errors.js'
import type { KnowledgeRequest, KnowledgeResult } from '../intelligence/knowledge.js'
import type { ReasoningEngine } from './engine.js'

export interface AnalysisRequest extends KnowledgeRequest, ReasoningRequest {}

export interface AnalysisResult {
  result: ReasoningResult
  /** Where the knowledge behind it came from. */
  knowledge: { origin: KnowledgeResult['origin']; revision: number; freshness: string }
}

/**
 * Wallet in, analysis out. It asks the knowledge service first (which reads no source while its knowledge is fresh), projects
 * the knowledge into the AI input and hands it to the reasoning engine. Everything is keyed by wallet AND network, so one
 * wallet's analysis is never served for another wallet or another network.
 */
export function createReasoningService(deps: {
  knowledge: { get(request: KnowledgeRequest): Promise<KnowledgeResult>; invalidate(request: KnowledgeRequest, reason: string): Promise<boolean> }
  engine: ReasoningEngine
  now?: () => number
}) {
  return {
    async analyze(request: AnalysisRequest): Promise<AnalysisResult> {
      const { chain, address, refresh, ...rest } = request
      const known = await deps.knowledge.get({ chain, address, refresh })
      if (!known.view) throw new ReasoningError('knowledge_unavailable')
      const k = known.view.knowledge
      const input = toAiReadyInput(k, (deps.now ?? Date.now)())
      const result = await deps.engine.analyze(input, rest, { refresh })
      return { result, knowledge: { origin: known.origin, revision: k.revision, freshness: known.view.freshness } }
    },
    /** The data of this wallet changed: forget its knowledge, its cached readings and its analyses. */
    async invalidate(request: KnowledgeRequest, reason: string): Promise<boolean> {
      const found = lookupActiveChain(request.chain)
      if (!found.ok) throw new EngineError('unsupported_chain')
      const address = parseAddress(request.address)
      if (!address) throw new EngineError('invalid_address')
      deps.engine.invalidateWallet(entityId.address(found.chain.caip2, address))
      return deps.knowledge.invalidate(request, reason)
    },
  }
}
