import { describe, expect, test } from 'bun:test'
import { createKnowledgeEngine } from '../../src/shared/intelligence/knowledge/engine'
import { InMemoryKnowledgeRepository } from '../../src/shared/intelligence/knowledge/repository'
import { createKnowledgeService } from '../../server/intelligence/knowledge'
import { createReasoningEngine } from '../../server/reasoning/engine'
import { UsageBudget } from '../../server/reasoning/budget'
import { createReasoningService } from '../../server/reasoning/service'
import { createReasoningEngineFrom } from '../../server/reasoning/index'
import { loadReasoningConfig } from '../../server/reasoning/config'
import { rejectionCode } from '../fixtures/helpers'
import { NOW } from '../fixtures/interp'
import { OTHER, WALLET, makeLayer } from '../fixtures/layer'
import { OPEN_QUESTION, ScriptedProvider, reply } from '../fixtures/reasoning'

/** The whole chain with fake sources: layer -> context -> interpretation -> knowledge -> projection -> reasoning. */
function stack(provider: ScriptedProvider | null) {
  let t = NOW()
  const made = makeLayer({}, { now: () => t })
  const knowledge = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: () => t })
  const knowledgeService = createKnowledgeService({ layer: made.layer, engine: knowledge })
  const engine = createReasoningEngine({
    provider,
    unavailableReason: 'No AI provider is configured (AI_PROVIDER is not set).',
    config: { timeoutMs: 1000, maxOutputTokens: 800, maxInputTokens: 20_000, maxFindings: 40, maxEvidence: 60, cacheTtlMs: 1_800_000, failureTtlMs: 15_000 },
    budget: new UsageBudget({ callsPerHour: 100, callsPerWalletPerHour: 100, tokensPerDay: 1_000_000 }, () => t),
    now: () => t,
  })
  const service = createReasoningService({ knowledge: knowledgeService, engine, now: () => t })
  return { ...made, service, engine, advance: (ms: number) => (t += ms) }
}

const noFindings = reply('Nothing to say.', [{ category: 'insufficient-evidence', statement: 'Not enough data.', references: [], rationale: 'Too few records.' }])

describe('[fixture] reasoning service: wallet in, analysis out', () => {
  test('without a provider it answers from the knowledge, reports the unavailable model, and keeps working', async () => {
    const { service } = stack(null)
    const a = await service.analyze({ chain: 'base-sepolia', address: WALLET })
    expect(a.result.answer).toMatchObject({ origin: 'deterministic', kind: 'overview' })
    expect(a.result.answer.subject.wallet).toContain(WALLET.toLowerCase())
    expect(a.knowledge).toMatchObject({ origin: 'computed', revision: 1 })
    const q = await service.analyze({ chain: 'base-sepolia', address: WALLET, question: OPEN_QUESTION })
    expect(q.result.meta.generative.status).toBe('unavailable')
    expect(q.knowledge.origin).toBe('stored')
  })

  test('fresh knowledge means no source is read again, whatever is asked', async () => {
    const { service, calls } = stack(null)
    await service.analyze({ chain: 'base-sepolia', address: WALLET })
    const before = { ...calls }
    await service.analyze({ chain: 'base-sepolia', address: WALLET, question: 'Which sessions exist?' })
    await service.analyze({ chain: 'base-sepolia', address: WALLET, question: OPEN_QUESTION })
    expect(calls).toEqual(before)
  })

  test('a model is asked only for the open question, and a repeat is served from the cache', async () => {
    const provider = new ScriptedProvider([noFindings])
    const { service } = stack(provider)
    await service.analyze({ chain: 'base-sepolia', address: WALLET })
    await service.analyze({ chain: 'base-sepolia', address: WALLET, question: 'Which sessions exist?' })
    expect(provider.calls).toBe(0)
    const first = await service.analyze({ chain: 'base-sepolia', address: WALLET, question: OPEN_QUESTION })
    const second = await service.analyze({ chain: 'base-sepolia', address: WALLET, question: OPEN_QUESTION })
    expect(provider.calls).toBe(1)
    expect(first.result.meta.generative.status).toBe('used')
    expect(second.result.meta.cached).toBe(true)
  })

  test('invalidating a wallet drops its knowledge and its analyses, so the next question reads and asks again', async () => {
    const provider = new ScriptedProvider([noFindings])
    const { service, calls, advance } = stack(provider)
    await service.analyze({ chain: 'base-sepolia', address: WALLET, question: OPEN_QUESTION })
    const txCalls = calls.txs
    expect(await service.invalidate({ chain: 'base-sepolia', address: WALLET }, 'data changed')).toBe(true)
    advance(10_000)
    const again = await service.analyze({ chain: 'base-sepolia', address: WALLET, question: OPEN_QUESTION })
    expect(again.knowledge.origin).toBe('computed')
    expect(calls.txs).toBeGreaterThan(txCalls)
    expect(provider.calls).toBe(2)
  })

  test('two wallets never share an analysis; each result is about its own wallet', async () => {
    const provider = new ScriptedProvider([noFindings])
    const { service } = stack(provider)
    const a = await service.analyze({ chain: 'base-sepolia', address: WALLET, question: OPEN_QUESTION })
    const b = await service.analyze({ chain: 'base-sepolia', address: OTHER, question: OPEN_QUESTION })
    expect(provider.calls).toBe(2)
    expect(a.result.answer.subject.wallet).not.toBe(b.result.answer.subject.wallet)
    expect(b.result.answer.subject.address.toLowerCase()).toBe(OTHER.toLowerCase())
  })

  test('another network, a bad address and a bad request are refused before any work', async () => {
    const { service, calls } = stack(null)
    expect(await rejectionCode(service.analyze({ chain: 'ethereum', address: WALLET }))).toBe('unsupported_chain')
    expect(await rejectionCode(service.analyze({ chain: 1, address: WALLET }))).toBe('unsupported_chain')
    expect(await rejectionCode(service.analyze({ chain: 'base-sepolia', address: 'nope' }))).toBe('invalid_address')
    expect(await rejectionCode(service.analyze({ chain: 'base-sepolia', address: WALLET, kind: 'explain', findingId: 'finding:nope' }))).toBe('finding_not_found')
    expect(await rejectionCode(service.invalidate({ chain: 'polygon', address: WALLET }, 'x'))).toBe('unsupported_chain')
    expect(calls.txs).toBe(1) // only the request that got as far as the wallet read anything
  })

  test('the engine built from the environment has no model by default, and answers anyway', () => {
    const engine = createReasoningEngineFrom(loadReasoningConfig({}))
    expect(engine.describe()).toMatchObject({ provider: null, unavailableReason: 'No AI provider is configured (AI_PROVIDER is not set).' })
    const configured = createReasoningEngineFrom(loadReasoningConfig({ AI_PROVIDER: 'openai-compatible', AI_BASE_URL: 'https://api.example.com/v1', AI_MODEL: 'm', AI_API_KEY: 'k' }))
    expect(configured.describe().provider).toEqual({ id: 'openai-compatible', model: 'm' })
    expect(JSON.stringify(configured.describe())).not.toContain('"k"')
  })
})
