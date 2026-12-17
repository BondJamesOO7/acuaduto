import { sharedKnowledgeService } from '../intelligence/knowledge.js'
import { UsageBudget } from './budget.js'
import { loadReasoningConfig } from './config.js'
import type { ReasoningConfig } from './config.js'
import { createReasoningEngine } from './engine.js'
import type { ReasoningEngine } from './engine.js'
import { createOpenAiCompatibleProvider } from './providers/openaiCompatible.js'
import { createReasoningService } from './service.js'

export { createReasoningEngine, analysisFingerprint, REASONING_ENGINE } from './engine.js'
export type { ReasoningEngine, ReasoningEngineDeps } from './engine.js'
export { createReasoningService } from './service.js'
export type { AnalysisRequest, AnalysisResult } from './service.js'
export { loadReasoningConfig, isPublicHostname } from './config.js'
export type { ReasoningConfig } from './config.js'
export { UsageBudget } from './budget.js'
export { createOpenAiCompatibleProvider } from './providers/openaiCompatible.js'

/** Builds the engine from a configuration. With no provider it still answers from the deterministic rules. */
export function createReasoningEngineFrom(config: ReasoningConfig, now?: () => number): ReasoningEngine {
  const provider = config.provider.kind === 'openai-compatible' ? createOpenAiCompatibleProvider(config.provider) : null
  return createReasoningEngine({
    provider,
    unavailableReason: config.provider.kind === 'none' ? config.provider.reason : '',
    config,
    budget: new UsageBudget(config.budget, now),
    now,
  })
}

let shared: ReasoningEngine | null = null
/** The reasoning engine of this server instance, configured from the environment (server side only). */
export function sharedReasoningEngine(): ReasoningEngine {
  shared ??= createReasoningEngineFrom(loadReasoningConfig(process.env))
  return shared
}

export function sharedReasoningService() {
  return createReasoningService({ knowledge: sharedKnowledgeService(), engine: sharedReasoningEngine() })
}
