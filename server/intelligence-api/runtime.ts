import { loadConfig } from '../engine/config.js'
import { RateLimiter } from '../engine/limits.js'
import { sharedKnowledgeService } from '../intelligence/knowledge.js'
import { loadReasoningConfig } from '../reasoning/config.js'
import { createReasoningEngineFrom, sharedReasoningEngine } from '../reasoning/index.js'
import type { ReasoningEngine } from '../reasoning/engine.js'
import { loadApiConfig } from './config.js'
import type { ApiConfig } from './config.js'
import { createFacade } from './facade.js'
import type { Facade, FacadeDeps } from './facade.js'
import { createGenerativeGate } from './gate.js'
import type { HandlerDeps } from './handler.js'

export interface ApiRuntime extends HandlerDeps {
  facade: Facade
  config: ApiConfig
}

type Env = Record<string, string | undefined>

/**
 * Builds the API from the environment. There are TWO reasoning engines: the shared one, which holds the provider if one is
 * configured, and a deterministic one with no provider at all. A request the gate does not authorise is answered by the second,
 * so it cannot reach a model whatever else is configured.
 */
export function createApiRuntime(env: Env = process.env, overrides: { knowledge?: FacadeDeps['knowledge']; engines?: FacadeDeps['engines']; now?: () => number } = {}): ApiRuntime {
  const config = loadApiConfig(env)
  const engineConfig = loadConfig(env)
  const reasoning = loadReasoningConfig(env)
  const generative: ReasoningEngine = overrides.engines?.generative ?? sharedReasoningEngine()
  const deterministic: ReasoningEngine = overrides.engines?.deterministic ?? createReasoningEngineFrom({ ...reasoning, provider: { kind: 'none', reason: 'Generative reasoning is not available to this request.' } })
  const gate = createGenerativeGate({ providerConfigured: generative.describe().provider !== null, enabled: config.generativeEnabled, token: config.accessToken })
  const facade = createFacade({
    knowledge: overrides.knowledge ?? sharedKnowledgeService(),
    engines: { generative, deterministic },
    gate,
    sources: [
      { id: 'rpc', label: 'Base Sepolia RPC', kind: 'rpc', enabled: true, capabilities: ['native-balance'] },
      { id: 'blockscout', label: 'Blockscout', kind: 'indexer', enabled: engineConfig.blockscoutEnabled, capabilities: ['token-holdings', 'account-transactions', 'token-transfers'] },
    ],
    limits: { readPerMinute: config.readPerMinute, askPerMinute: config.askPerMinute, questionMaxChars: 500 },
    now: overrides.now,
  })
  return { facade, config, limiters: { read: new RateLimiter(config.readPerMinute), ask: new RateLimiter(config.askPerMinute) } }
}

let shared: ApiRuntime | null = null
/** One runtime per warm server instance, so the caches, the knowledge and the limiters are shared by the endpoints. */
export function sharedApiRuntime(): ApiRuntime {
  shared ??= createApiRuntime()
  return shared
}
