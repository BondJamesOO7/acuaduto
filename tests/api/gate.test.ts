import { describe, expect, test } from 'bun:test'
import { loadApiConfig } from '../../server/intelligence-api/config'
import { createGenerativeGate } from '../../server/intelligence-api/gate'
import { deterministicAnswer, normalizeRequest } from '../../src/shared/intelligence/reasoning/deterministic'
import { ReasoningError } from '../../src/shared/intelligence/reasoning/types'
import { OPEN_QUESTION, findingId, inputFor } from '../fixtures/reasoning'

const TOKEN = 'T'.repeat(40)

describe('API configuration', () => {
  test('paid generation is off by default; limits have safe defaults and caps', () => {
    expect(loadApiConfig({})).toEqual({ readPerMinute: 60, askPerMinute: 12, generativeEnabled: false, accessToken: undefined })
    expect(loadApiConfig({ AI_GENERATIVE_ENABLED: 'yes' }).generativeEnabled).toBe(false)
    expect(loadApiConfig({ AI_GENERATIVE_ENABLED: ' TRUE ' }).generativeEnabled).toBe(true)
    expect(loadApiConfig({ ASK_RATE_LIMIT_PER_MINUTE: '99999' }).askPerMinute).toBe(12)
    expect(loadApiConfig({ INTELLIGENCE_RATE_LIMIT_PER_MINUTE: 'abc' }).readPerMinute).toBe(60)
  })

  test('a token shorter than 32 characters is treated as not set', () => {
    expect(loadApiConfig({ AI_ACCESS_TOKEN: 'short' }).accessToken).toBeUndefined()
    expect(loadApiConfig({ AI_ACCESS_TOKEN: TOKEN }).accessToken).toBe(TOKEN)
  })
})

describe('the generative gate: every condition, checked on the server', () => {
  const gate = (o: Partial<Parameters<typeof createGenerativeGate>[0]>) => createGenerativeGate({ providerConfigured: true, enabled: true, token: TOKEN, ...o })
  test('allowed only with a provider, the switch and the presented secret', () => {
    expect(gate({}).decide(`Bearer ${TOKEN}`)).toEqual({ allowed: true, reason: 'available' })
    expect(gate({ providerConfigured: false }).decide(`Bearer ${TOKEN}`)).toEqual({ allowed: false, reason: 'not-configured' })
    expect(gate({ enabled: false }).decide(`Bearer ${TOKEN}`)).toEqual({ allowed: false, reason: 'disabled' })
    expect(gate({ token: undefined }).decide(`Bearer ${TOKEN}`)).toEqual({ allowed: false, reason: 'unauthorized' })
    expect(gate({}).decide(undefined)).toEqual({ allowed: false, reason: 'unauthorized' })
    expect(gate({}).decide('Bearer nope')).toEqual({ allowed: false, reason: 'unauthorized' })
    expect(gate({}).decide(`Bearer ${TOKEN}x`)).toEqual({ allowed: false, reason: 'unauthorized' })
    expect(gate({}).decide(`Token ${TOKEN}`)).toEqual({ allowed: false, reason: 'unauthorized' })
  })
})

describe('[fixture] follow-up questions and "what happened recently"', () => {
  test('a question may carry the finding being discussed; it must exist', async () => {
    const input = await inputFor()
    const id = findingId(input, (f) => f.type === 'approval-then-operation')
    expect(normalizeRequest({ kind: 'question', question: 'why?', findingId: id }, input).findingId).toBe(id)
    expect(() => normalizeRequest({ kind: 'question', question: 'why?', findingId: 'finding:nope' }, input)).toThrow(ReasoningError)
  })

  test('"why?" about a finding is explained by rules in English, Portuguese and Spanish; an unrelated question is not hijacked', async () => {
    const input = await inputFor()
    const id = findingId(input, (f) => f.type === 'approval-then-operation')
    for (const q of ['why?', 'Can you explain more?', 'Por que isso?', 'explique melhor', '¿Por qué?', 'explica más']) {
      const out = deterministicAnswer(input, normalizeRequest({ kind: 'question', question: q, findingId: id }, input))
      expect([q, out.answer.kind, out.answer.conclusions[0]?.references]).toEqual([q, 'question', [id]])
      expect(out.sufficient).toBe(true)
    }
    const other = deterministicAnswer(input, normalizeRequest({ kind: 'question', question: 'Which sessions exist?', findingId: id }, input))
    expect(other.answer.conclusions.some((c) => c.references.length > 1 || c.references[0] !== id || other.answer.conclusions.length > 1)).toBe(true)
    expect(deterministicAnswer(input, normalizeRequest({ kind: 'question', question: OPEN_QUESTION, findingId: id }, input)).sufficient).toBe(false)
  })

  test('recent activity: the summary and the latest records by their time, nothing guessed', async () => {
    const input = await inputFor()
    for (const q of ['What happened recently?', 'O que aconteceu recentemente?', '¿Qué pasó recientemente?', 'latest activity']) {
      const out = deterministicAnswer(input, normalizeRequest({ kind: 'question', question: q }, input))
      expect(out.sufficient).toBe(true)
      expect(out.answer.conclusions[0].statement).toContain('transactions')
      expect(out.answer.conclusions.length).toBeGreaterThan(1)
      expect(out.answer.conclusions.length).toBeLessThanOrEqual(6)
    }
  })

  test('the statements the screens translate are fixed sentences, not text with numbers or lists glued in', async () => {
    const input = await inputFor()
    const none = deterministicAnswer(input, normalizeRequest({ kind: 'question', question: 'Are there any anomalies?' }, input))
    expect(none.answer.conclusions[0].statement).toBe('No findings of that kind were identified in the loaded history. That is not proof that none exist: the history may be partial or too small.')
    const incomplete = deterministicAnswer(input, normalizeRequest({ kind: 'question', question: 'What is missing?' }, input))
    expect(incomplete.answer.conclusions[incomplete.answer.conclusions.length - 1]?.statement).toBe('Some information is missing or may be out of date. See the notes and the list of what is missing.')
  })
})
