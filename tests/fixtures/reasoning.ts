/**
 * FIXTURES for the AI Reasoning Engine tests. The "provider" below is a scripted stand-in: it answers with whatever the test
 * decides. No model, no network and no key is involved, so none of these tests says anything about a real model's quality.
 */
import { createKnowledgeEngine } from '../../src/shared/intelligence/knowledge/engine'
import { toAiReadyInput } from '../../src/shared/intelligence/knowledge/ai'
import type { AiReadyInput } from '../../src/shared/intelligence/knowledge/ai'
import { InMemoryKnowledgeRepository } from '../../src/shared/intelligence/knowledge/repository'
import { indexFindings } from '../../src/shared/intelligence/reasoning/findings'
import { ProviderError } from '../../src/shared/intelligence/reasoning/types'
import type { ProviderRequest, ProviderResponse, ReasoningProvider } from '../../src/shared/intelligence/reasoning/types'
import { createReasoningEngine } from '../../server/reasoning/engine'
import { UsageBudget } from '../../server/reasoning/budget'
import { entityId } from '../../src/shared/intelligence/ids'
import { BASE, MARKET, W, ev } from './canon'
import { NOW, approval, at, call, ctxFrom, transferOut } from './interp'

export type Rec = Parameters<typeof ctxFrom>[0]

/** A history with an approval, a bet, a run of createMarket calls and a transfer: sessions, hypotheses and facts. */
export function richHistory(): Rec {
  const b = call(5, { method: 'bet' })
  const e = ev(0, 1, { from: W, to: MARKET, timestamp: at(5), hash: b.hash, transaction: b.id, id: entityId.event(BASE, b.hash, 1) })
  return [approval(1), b, e, call(20), call(22), call(24), transferOut(40)]
}

/** The AI input for a history, built through the real engines (context, interpretation, knowledge, projection). */
export async function inputFor(records: Rec = richHistory(), options: Parameters<typeof ctxFrom>[1] = {}): Promise<AiReadyInput> {
  const engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: NOW })
  const out = await engine.ingest(ctxFrom(records, options))
  if (out.status === 'rejected' || out.status === 'conflict') throw new Error(out.status)
  return toAiReadyInput(out.knowledge, NOW())
}

export type Behavior = string | Error | ((request: ProviderRequest, signal: AbortSignal) => Promise<ProviderResponse>) | { hang: true }

/** A scripted provider: one behaviour per call (the last one repeats). It records every request it receives. */
export class ScriptedProvider implements ReasoningProvider {
  readonly id = 'scripted'
  readonly model = 'scripted-model'
  readonly requests: ProviderRequest[] = []
  aborted = 0
  constructor(private readonly script: Behavior[] = [], private usage: ProviderResponse['usage'] = { inputTokens: 1000, outputTokens: 200 }) {}
  get calls(): number {
    return this.requests.length
  }
  complete(request: ProviderRequest, signal: AbortSignal): Promise<ProviderResponse> {
    this.requests.push(request)
    const step = this.script[Math.min(this.requests.length - 1, this.script.length - 1)]
    if (typeof step === 'object' && !(step instanceof Error) && 'hang' in step) {
      return new Promise((_, reject) => signal.addEventListener('abort', () => ((this.aborted += 1), reject(new ProviderError('timeout')))))
    }
    if (step instanceof Error) return Promise.reject(step)
    if (typeof step === 'function') return step(request, signal)
    return Promise.resolve({ text: step, usage: this.usage, model: this.model })
  }
}

export interface ModelConclusion {
  category: string
  statement: string
  references: string[]
  rationale: string
  missing?: string[]
  confidence?: string
}

export const reply = (answer: string, conclusions: ModelConclusion[]): string => JSON.stringify({ answer, conclusions })

/** The id of the first finding of a kind in the input. */
export function findingId(input: AiReadyInput, pick: (f: { kind: string; type: string }) => boolean): string {
  const found = [...indexFindings(input).values()].find(pick)
  if (!found) throw new Error('no such finding in the fixture')
  return found.id
}

export const OPEN_QUESTION = 'Tell me the story of what this wallet has been doing'

export interface Rig {
  engine: ReturnType<typeof createReasoningEngine>
  provider: ScriptedProvider | null
  budget: UsageBudget
  clock: { now: () => number; advance: (ms: number) => number }
}

export function rig(script: Behavior[] | null, overrides: { timeoutMs?: number; maxInputTokens?: number; budget?: Partial<ConstructorParameters<typeof UsageBudget>[0]>; cacheTtlMs?: number; failureTtlMs?: number } = {}): Rig {
  let t = NOW()
  const clock = { now: () => t, advance: (ms: number) => (t += ms) }
  const provider = script ? new ScriptedProvider(script) : null
  const budget = new UsageBudget({ callsPerHour: 100, callsPerWalletPerHour: 100, tokensPerDay: 1_000_000, ...overrides.budget }, clock.now)
  const engine = createReasoningEngine({
    provider,
    unavailableReason: 'No AI provider is configured (AI_PROVIDER is not set).',
    config: { timeoutMs: overrides.timeoutMs ?? 1000, maxOutputTokens: 800, maxInputTokens: overrides.maxInputTokens ?? 20_000, maxFindings: 40, maxEvidence: 60, cacheTtlMs: overrides.cacheTtlMs ?? 1_800_000, failureTtlMs: overrides.failureTtlMs ?? 15_000 },
    budget,
    now: clock.now,
  })
  return { engine, provider, budget, clock }
}
