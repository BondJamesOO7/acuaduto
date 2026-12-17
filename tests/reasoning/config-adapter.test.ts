import { describe, expect, test } from 'bun:test'
import { loadReasoningConfig, isPublicHostname } from '../../server/reasoning/config'
import { createOpenAiCompatibleProvider } from '../../server/reasoning/providers/openaiCompatible'
import { ProviderError } from '../../src/shared/intelligence/reasoning/types'
import type { ProviderFailure } from '../../src/shared/intelligence/reasoning/types'
import { rejectionCode } from '../fixtures/helpers'

const KEY = 'sk-test-DO-NOT-USE-0123456789'
const GOOD = { AI_PROVIDER: 'openai-compatible', AI_BASE_URL: 'https://api.example.com/v1', AI_MODEL: 'some-model:1.0', AI_API_KEY: KEY }

describe('configuration (server side only; nothing configured means no AI, not an error)', () => {
  test('the default is "none", with a reason', () => {
    const c = loadReasoningConfig({})
    expect(c.provider).toEqual({ kind: 'none', reason: 'No AI provider is configured (AI_PROVIDER is not set).' })
    expect(loadReasoningConfig({ AI_PROVIDER: 'none' }).provider.kind).toBe('none')
  })

  test('a complete configuration builds the provider settings', () => {
    const p = loadReasoningConfig(GOOD).provider
    expect(p).toMatchObject({ kind: 'openai-compatible', host: 'api.example.com', model: 'some-model:1.0' })
  })

  test('anything incomplete or unsafe means "none", with a reason that names the variable but never a value', () => {
    const cases: Array<[Record<string, string>, RegExp]> = [
      [{ ...GOOD, AI_API_KEY: '' }, /AI_API_KEY not set/],
      [{ ...GOOD, AI_MODEL: '' }, /AI_MODEL not set/],
      [{ ...GOOD, AI_BASE_URL: '' }, /AI_BASE_URL not set/],
      [{ ...GOOD, AI_PROVIDER: 'magic' }, /does not have/],
      [{ ...GOOD, AI_BASE_URL: 'http://api.example.com/v1' }, /https/],
      [{ ...GOOD, AI_BASE_URL: 'https://user:pw@api.example.com/v1' }, /https/],
      [{ ...GOOD, AI_BASE_URL: 'https://api.example.com:8443/v1' }, /https/],
      [{ ...GOOD, AI_BASE_URL: 'https://localhost/v1' }, /public host/],
      [{ ...GOOD, AI_BASE_URL: 'https://127.0.0.1/v1' }, /public host/],
      [{ ...GOOD, AI_BASE_URL: 'https://10.0.0.5/v1' }, /public host/],
      [{ ...GOOD, AI_BASE_URL: 'https://[::1]/v1' }, /public host/],
      [{ ...GOOD, AI_BASE_URL: 'https://metadata.internal/v1' }, /public host/],
      [{ ...GOOD, AI_BASE_URL: 'not a url' }, /valid URL/],
      [{ ...GOOD, AI_MODEL: 'bad model; rm -rf' }, /characters/],
    ]
    for (const [env, re] of cases) {
      const p = loadReasoningConfig(env).provider
      expect(p.kind).toBe('none')
      if (p.kind === 'none') {
        expect(p.reason).toMatch(re)
        expect(p.reason).not.toContain(KEY)
        expect(p.reason).not.toContain('api.example.com')
      }
    }
  })

  test('limits have defaults, accept sane overrides and ignore nonsense', () => {
    const d = loadReasoningConfig({})
    expect(d).toMatchObject({ timeoutMs: 15_000, maxOutputTokens: 800, maxInputTokens: 6000, budget: { callsPerHour: 60, callsPerWalletPerHour: 10, tokensPerDay: 200_000 }, cacheTtlMs: 1_800_000 })
    const o = loadReasoningConfig({ AI_TIMEOUT_MS: '5000', AI_MAX_CALLS_PER_HOUR: '5', AI_MAX_TOKENS_PER_DAY: '50000', AI_CACHE_TTL_SECONDS: '60' })
    expect(o).toMatchObject({ timeoutMs: 5000, budget: { callsPerHour: 5, tokensPerDay: 50_000 }, cacheTtlMs: 60_000 })
    const bad = loadReasoningConfig({ AI_TIMEOUT_MS: '999999', AI_MAX_CALLS_PER_HOUR: '-3', AI_MAX_OUTPUT_TOKENS: 'lots' })
    expect(bad.timeoutMs).toBe(15_000)
    expect(bad.budget.callsPerHour).toBe(60)
    expect(bad.maxOutputTokens).toBe(800)
  })

  test('public host names only', () => {
    expect(isPublicHostname('api.example.com')).toBe(true)
    for (const h of ['localhost', 'a.localhost', 'x.local', 'x.internal', 'nodots', '1.2.3.4', '[::1]', 'x.home.arpa']) expect(isPublicHostname(h)).toBe(false)
  })
})

const cfg = { baseUrl: 'https://api.example.com/v1', host: 'api.example.com', model: 'm', apiKey: KEY }
const ok = (body: unknown, init: { status?: number; headers?: Record<string, string> } = {}) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: init.status ?? 200, headers: { 'content-type': 'application/json', ...init.headers } })
const asFetch = (fn: (url: URL, init: RequestInit) => Promise<Response>) => ((url: URL, init: RequestInit) => fn(url, init)) as unknown as typeof fetch
const REQ = { system: 'S', user: 'U', maxOutputTokens: 100 }
const signal = new AbortController().signal

describe('the OpenAI-compatible adapter (fake fetch: no network, no key)', () => {
  test('one POST to the configured host, https, no redirects, key only in the header, and no tools in the body', async () => {
    const calls: Array<{ url: URL; init: RequestInit }> = []
    const p = createOpenAiCompatibleProvider(cfg, asFetch((url, init) => (calls.push({ url, init }), Promise.resolve(ok({ choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 11, completion_tokens: 7 } })))))
    const out = await p.complete(REQ, signal)
    const seen = calls[0]
    expect(out).toEqual({ text: '{"a":1}', usage: { inputTokens: 11, outputTokens: 7 }, model: 'm' })
    expect(String(seen?.url)).toBe('https://api.example.com/v1/chat/completions')
    expect(seen?.init.method).toBe('POST')
    expect(seen?.init.redirect).toBe('error')
    expect((seen?.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`)
    expect(String(seen?.url)).not.toContain(KEY)
    const body = JSON.parse(typeof seen?.init.body === 'string' ? seen.init.body : '{}') as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'temperature'])
    expect(body.temperature).toBe(0)
    expect((body.messages as Array<{ role: string }>).map((m) => m.role)).toEqual(['system', 'user'])
  })

  test('a base URL with or without a trailing slash gives the same endpoint', async () => {
    const urls: string[] = []
    for (const baseUrl of ['https://api.example.com/v1', 'https://api.example.com/v1/']) {
      await createOpenAiCompatibleProvider({ ...cfg, baseUrl }, asFetch((u) => (urls.push(String(u)), Promise.resolve(ok({ choices: [{ message: { content: 'x' } }] }))))).complete(REQ, signal)
    }
    expect(new Set(urls).size).toBe(1)
  })

  test.each([
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [429, 'rate_limited'],
    [408, 'timeout'],
    [504, 'timeout'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [400, 'bad_response'],
    [404, 'bad_response'],
  ] as Array<[number, ProviderFailure]>)('HTTP %i is "%s", and nothing from the body, the URL or the key is in the error', async (status, code) => {
    const p = createOpenAiCompatibleProvider(cfg, asFetch(() => Promise.resolve(ok({ error: { message: `secret ${KEY} detail` } }, { status }))))
    const error = await p.complete(REQ, signal).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderError)
    expect((error as ProviderError).code).toBe(code)
    expect(String((error as Error).message)).not.toContain(KEY)
  })

  test('network failures and aborts are mapped; malformed or oversized bodies are bad responses', async () => {
    expect(await rejectionCode(createOpenAiCompatibleProvider(cfg, asFetch(() => Promise.reject(new TypeError('connect failed to https://api.example.com')))).complete(REQ, signal))).toBe('unavailable')
    expect(await rejectionCode(createOpenAiCompatibleProvider(cfg, asFetch(() => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))).complete(REQ, signal))).toBe('timeout')
    for (const body of ['not json', '{}', JSON.stringify({ choices: [] }), JSON.stringify({ choices: [{ message: { content: 42 } }] }), 'x'.repeat(300_000)]) {
      expect(await rejectionCode(createOpenAiCompatibleProvider(cfg, asFetch(() => Promise.resolve(ok(body)))).complete(REQ, signal))).toBe('bad_response')
    }
  })

  test('a missing usage block is fine (the estimate is used); an unsafe configured URL is refused before any call', async () => {
    const p = createOpenAiCompatibleProvider(cfg, asFetch(() => Promise.resolve(ok({ choices: [{ message: { content: 'x' } }] }))))
    expect((await p.complete(REQ, signal)).usage).toBeNull()
    let called = false
    const bad = createOpenAiCompatibleProvider({ ...cfg, host: 'other.example.com' }, asFetch(() => ((called = true), Promise.resolve(ok({})))))
    expect(await rejectionCode(bad.complete(REQ, signal))).toBe('unavailable')
    expect(called).toBe(false)
  })
})
