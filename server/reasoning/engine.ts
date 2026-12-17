import { TtlCache } from '../engine/cache.js'
import { stableStringify, fingerprint } from '../../src/shared/intelligence/knowledge/hash.js'
import type { AiReadyInput } from '../../src/shared/intelligence/knowledge/ai.js'
import type { EngineOutcome, Provenance } from '../../src/shared/intelligence/types.js'
import { deterministicAnswer, normalizeRequest } from '../../src/shared/intelligence/reasoning/deterministic.js'
import { indexFindings, isFresh } from '../../src/shared/intelligence/reasoning/findings.js'
import { PROMPT_VERSION, SYSTEM_PROMPT, buildUserMessage, estimateTokens, selectForPrompt } from '../../src/shared/intelligence/reasoning/prompt.js'
import { checkProposal, parseModelText } from '../../src/shared/intelligence/reasoning/validate.js'
import { ProviderError, REASONING_SCHEMA, ReasoningError } from '../../src/shared/intelligence/reasoning/types.js'
import type { GenerativeStatus, ReasoningAnswer, ReasoningProvider, ReasoningRequest, ReasoningResult, SecurityFlag } from '../../src/shared/intelligence/reasoning/types.js'
import { UsageBudget } from './budget.js'
import type { ReasoningConfig } from './config.js'

export const REASONING_ENGINE = { id: 'meridian.reasoning-engine', version: '1.0.0' } as const

interface Generated {
  answer: ReasoningAnswer
  usage: { inputTokens: number; outputTokens: number } | null
}

/** A model call that did not produce a usable answer. It is remembered briefly so the same request is not repeated at once. */
class GenerativeFailure extends Error {
  constructor(
    readonly status: Exclude<GenerativeStatus, 'used' | 'not-needed' | 'unavailable' | 'input-too-large'>,
    readonly detail: string,
    readonly rejected: string[] = [],
  ) {
    super(status)
    this.name = 'GenerativeFailure'
  }
}

export interface ReasoningEngineDeps {
  provider: ReasoningProvider | null
  /** Why there is no provider (shown to the caller; never contains a secret). */
  unavailableReason: string
  config: Pick<ReasoningConfig, 'timeoutMs' | 'maxOutputTokens' | 'maxInputTokens' | 'maxFindings' | 'maxEvidence' | 'cacheTtlMs' | 'failureTtlMs'>
  budget: UsageBudget
  now?: () => number
  cache?: TtlCache<Generated>
}

/**
 * What the analysis depends on: the findings, their levels, the data quality and whether the knowledge is fresh. Times of
 * reading are left out, so the same data read twice is the same analysis; any change in a finding or a level changes it.
 */
export function analysisFingerprint(input: AiReadyInput): string {
  return fingerprint(
    stableStringify({
      observed: input.observed.map((s) => [s.id, s.type, s.attributes, s.records]),
      interpreted: input.interpreted.map((s) => [s.id, s.confidence.level, s.attributes, s.records]),
      hypotheses: input.hypotheses.map((s) => [s.id, s.confidence.level, s.attributes, s.records]),
      fresh: isFresh(input),
      overall: input.dataQuality.overall,
      sample: input.dataQuality.sample.level,
      conflicts: input.dataQuality.unresolvedConflicts,
    }),
  )
}

const FAILURE_FROM_PROVIDER: Record<string, string> = {
  unavailable: 'The AI provider is not available.',
  timeout: 'The AI provider took too long to answer.',
  rate_limited: 'The AI provider is limiting requests.',
  unauthorized: 'The AI provider refused the credentials.',
  bad_response: 'The AI provider sent a response this engine could not read.',
}

/**
 * The AI Reasoning Engine. It answers from the deterministic rules whenever they are enough, and asks a model only for free-form
 * questions the rules do not recognise. A model's answer is a proposal: it must pass `checkProposal` (references that exist, a
 * category no stronger than its evidence, no invented identifiers, dates, prices or accusations, no causal claims, no raised
 * confidence), and anything that fails is discarded in favour of the deterministic answer. With no provider, a spent budget, a
 * timeout or an invalid answer the engine still answers, and says what happened in `meta.generative`.
 */
export function createReasoningEngine(deps: ReasoningEngineDeps) {
  const now = deps.now ?? Date.now
  const cache = deps.cache ?? new TtlCache<Generated>(200, now)
  const { config, provider, budget } = deps

  async function analyze(input: AiReadyInput, request?: ReasoningRequest, options: { refresh?: boolean } = {}): Promise<ReasoningResult> {
    const norm = normalizeRequest(request, input)
    const det = deterministicAnswer(input, norm)
    const flags: SecurityFlag[] = [...norm.flags]
    const meta = (generative: ReasoningResult['meta']['generative'], extra: Partial<ReasoningResult['meta']> = {}): ReasoningResult['meta'] => ({
      generative,
      cached: false,
      provider: provider ? { id: provider.id, model: provider.model } : null,
      usage: null,
      flags,
      rejected: [],
      generatedAt: new Date(now()).toISOString(),
      ...extra,
    })
    // Deterministic results come first: no model is asked when the rules are enough.
    if (det.sufficient) return { answer: det.answer, meta: meta({ status: 'not-needed', detail: det.why }) }
    if (!provider) return { answer: det.answer, meta: meta({ status: 'unavailable', detail: deps.unavailableReason }, { provider: null }) }

    const view = selectForPrompt(input, norm, { maxFindings: config.maxFindings, maxEvidence: config.maxEvidence })
    flags.push(...view.flags)
    const user = buildUserMessage(view, norm, input)
    const estimate = estimateTokens(SYSTEM_PROMPT) + estimateTokens(user)
    if (estimate > config.maxInputTokens) return { answer: det.answer, meta: meta({ status: 'input-too-large', detail: 'The prompt would exceed the configured input limit.' }) }

    const wallet = input.subject.wallet
    const key = `reason:${wallet}:${fingerprint(stableStringify({ p: provider.id, m: provider.model, v: PROMPT_VERSION, k: norm.kind, q: norm.question?.toLowerCase() ?? null, f: norm.findingId, c: analysisFingerprint(input) }))}`
    const index = indexFindings(input)

    const loaded = await cache.getOrLoad(key, { ttlMs: config.cacheTtlMs, errorTtlMs: config.failureTtlMs, refresh: options.refresh }, async () => {
      const reservation = budget.reserve(wallet, estimate + config.maxOutputTokens)
      if (!reservation.ok) throw new GenerativeFailure('budget-exhausted', `The AI usage limit (${reservation.scope}) is reached.`)
      const controller = new AbortController()
      let timer: ReturnType<typeof setTimeout> | undefined
      let response
      try {
        response = await Promise.race([
          provider.complete({ system: SYSTEM_PROMPT, user, maxOutputTokens: config.maxOutputTokens }, controller.signal),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              controller.abort()
              reject(new ProviderError('timeout'))
            }, config.timeoutMs)
          }),
        ])
      } catch (error) {
        controller.abort()
        // The call was made (or may have been), so its estimate stays counted.
        const code = error instanceof ProviderError ? error.code : 'unavailable'
        throw new GenerativeFailure(code === 'timeout' ? 'timeout' : 'provider-error', FAILURE_FROM_PROVIDER[code] ?? FAILURE_FROM_PROVIDER.unavailable)
      } finally {
        clearTimeout(timer)
      }
      budget.settle(reservation, response.usage ? response.usage.inputTokens + response.usage.outputTokens : null)

      const parsed = parseModelText(response.text)
      if (!parsed.ok) throw new GenerativeFailure('invalid-output', 'The model did not answer with the required JSON.', [parsed.reason])
      const checked = checkProposal(parsed.value, view, index, input)
      if (!checked.ok) throw new GenerativeFailure('invalid-output', 'The model answer failed the checks and was discarded.', checked.reasons)
      const answer: ReasoningAnswer = {
        schema: REASONING_SCHEMA,
        subject: input.subject,
        kind: norm.kind,
        status: 'answered',
        origin: 'generative',
        answer: checked.answer,
        conclusions: checked.conclusions,
        dataNotes: input.dataQuality.caveats,
      }
      return { answer, usage: response.usage }
    })

    if (loaded.ok) {
      const stale = loaded.staleError !== undefined
      return { answer: loaded.value.answer, meta: meta({ status: 'used', detail: stale ? 'The latest attempt failed; this is the previous analysis of the same data.' : null }, { cached: loaded.cached, usage: loaded.cached ? null : loaded.value.usage }) }
    }
    const failure = loaded.error instanceof GenerativeFailure ? loaded.error : new GenerativeFailure('provider-error', FAILURE_FROM_PROVIDER.unavailable)
    return { answer: det.answer, meta: meta({ status: failure.status, detail: failure.detail }, { cached: loaded.cached, rejected: failure.rejected }) }
  }

  /** The `ReasoningEngineContract`: the same analysis as an `EngineOutcome`, so it plugs into the pipeline like the other engines. */
  async function reason(input: AiReadyInput, request?: ReasoningRequest): Promise<EngineOutcome<ReasoningResult>> {
    const provenance: Provenance[] = []
    try {
      const value = await analyze(input, request)
      const evidence = [...new Set(value.answer.conclusions.flatMap((c) => c.records))].map((entity) => ({ entity }))
      return { status: value.answer.status === 'insufficient' ? 'empty' : 'ok', value, evidence, provenance }
    } catch (error) {
      if (error instanceof ReasoningError) return { status: 'error', error: { code: error.code, message: error.message }, provenance }
      return { status: 'error', error: { code: 'reasoning_failed', message: 'The analysis could not be completed.' }, provenance }
    }
  }

  return {
    ...REASONING_ENGINE,
    analyze,
    reason,
    /** Forgets the analyses of one wallet (for example when its data changed). */
    invalidateWallet: (walletId: string): number => cache.deletePrefix(`reason:${walletId}:`),
    describe: () => ({ ...REASONING_ENGINE, provider: provider ? { id: provider.id, model: provider.model } : null, unavailableReason: provider ? null : deps.unavailableReason, usage: budget.snapshot() }),
  }
}

export type ReasoningEngine = ReturnType<typeof createReasoningEngine>
