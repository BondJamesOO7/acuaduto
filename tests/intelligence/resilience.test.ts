import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { fetchJson } from '../../server/engine/http'
import { DEFAULT_RETRY, retryDelay, withRetry } from '../../server/engine/retry'
import { createBlockscout } from '../../server/engine/providers/blockscout'
import { TtlCache } from '../../server/engine/cache'
import { WALLET, page } from '../fixtures/blockscout'
import { rejectionCode } from '../fixtures/helpers'

const w = WALLET as `0x${string}`
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const policy = (waits: number[]) => ({ ...DEFAULT_RETRY, sleep: (ms: number) => (waits.push(ms), Promise.resolve()) })

describe('retries with backoff (limited)', () => {
  test('a timeout or an unavailable source is retried once, after a wait, and then succeeds', async () => {
    const waits: number[] = []
    let tries = 0
    const result = await withRetry(() => (++tries === 1 ? Promise.reject(new EngineError('provider_unavailable')) : Promise.resolve('ok')), policy(waits))
    expect(result).toBe('ok')
    expect(tries).toBe(2)
    expect(waits).toEqual([300])
  })
  test('the number of tries is capped, and the last error is thrown', async () => {
    const waits: number[] = []
    let tries = 0
    expect(await rejectionCode(withRetry(() => (++tries, Promise.reject(new EngineError('provider_timeout'))), { ...policy(waits), attempts: 3 }))).toBe('provider_timeout')
    expect(tries).toBe(3)
    expect(waits).toEqual([300, 600])
  })
  test('the wait grows but never past the cap', () => {
    const p = { ...DEFAULT_RETRY, attempts: 10, baseDelayMs: 500, maxDelayMs: 1500 }
    expect([1, 2, 3, 4].map((n) => retryDelay(new EngineError('provider_timeout'), n, p))).toEqual([500, 1000, 1500, 1500])
  })
  test.each(['provider_blocked', 'provider_bad_response', 'provider_disabled', 'invalid_address', 'internal_error'] as const)('%s is never retried', async (code) => {
    let tries = 0
    expect(await rejectionCode(withRetry(() => (++tries, Promise.reject(new EngineError(code))), policy([])))).toBe(code)
    expect(tries).toBe(1)
  })
  test('an error that is not an EngineError is never retried', async () => {
    let tries = 0
    expect(await rejectionCode(withRetry(() => (++tries, Promise.reject(Object.assign(new Error('x'), { code: 'plain' }))), policy([])))).toBe('plain')
    expect(tries).toBe(1)
  })
  test('rate limits: retried only when the source asked for a short wait; a long wait or no hint is respected', () => {
    expect(retryDelay(new EngineError('provider_rate_limited', 429, 1000), 1, DEFAULT_RETRY)).toBe(1000)
    expect(retryDelay(new EngineError('provider_rate_limited', 429, 60_000), 1, DEFAULT_RETRY)).toBeNull()
    expect(retryDelay(new EngineError('provider_rate_limited', 429), 1, DEFAULT_RETRY)).toBeNull()
  })
  test('Retry-After is read from the source answer (seconds, bounded) and ignored when it is not a plain number', async () => {
    const run = (header: string) => fetchJson(new URL('https://api.example.test/x'), { allowedHosts: ['api.example.test'], timeoutMs: 100, fetchImpl: (() => Promise.resolve(json({}, 429, { 'retry-after': header }))) as unknown as typeof fetch }).catch((e: unknown) => e as EngineError)
    expect(((await run('2')) as EngineError).retryAfterMs).toBe(2000)
    expect(((await run('Wed, 21 Oct 2026 07:28:00 GMT')) as EngineError).retryAfterMs).toBeUndefined()
  })
})

describe('the Blockscout adapter retries momentary failures and nothing else', () => {
  const build = (responses: Array<() => Response>, waits: number[] = []) => {
    let i = 0
    const fetchImpl = (() => Promise.resolve(responses[Math.min(i++, responses.length - 1)]())) as unknown as typeof fetch
    return { bs: createBlockscout({ timeoutMs: 1000, fetchImpl, retry: policy(waits) }), tries: () => i }
  }
  test('503 then 200: the second answer is used', async () => {
    const { bs, tries } = build([() => json({}, 503), () => json(page([]))])
    expect(await bs.listTokens(w, null)).toEqual(page([]))
    expect(tries()).toBe(2)
  })
  test('429 with a short Retry-After then 200', async () => {
    const waits: number[] = []
    const { bs, tries } = build([() => json({}, 429, { 'retry-after': '1' }), () => json(page([]))], waits)
    await bs.listTokens(w, null)
    expect(tries()).toBe(2)
    expect(waits).toEqual([1000])
  })
  test('429 without a hint is not hammered', async () => {
    const { bs, tries } = build([() => json({}, 429)])
    expect(await rejectionCode(bs.listTokens(w, null))).toBe('provider_rate_limited')
    expect(tries()).toBe(1)
  })
  test('403 and malformed answers are not retried; persistent 500 stops after the attempts', async () => {
    const blocked = build([() => json({}, 403)])
    expect(await rejectionCode(blocked.bs.listTokens(w, null))).toBe('provider_blocked')
    expect(blocked.tries()).toBe(1)
    const down = build([() => json({}, 500)])
    expect(await rejectionCode(down.bs.listTokens(w, null))).toBe('provider_unavailable')
    expect(down.tries()).toBe(2)
  })
})

describe('cache invalidation', () => {
  test('deletePrefix removes one wallet and leaves the others', async () => {
    const cache = new TtlCache<number>()
    const opts = { ttlMs: 60_000, errorTtlMs: 100 }
    for (const key of ['84532:0xaaa:balance', '84532:0xaaa:tokens:', '84532:0xaaa:activity:', '84532:0xbbb:balance', '11155111:0xaaa:balance']) await cache.getOrLoad(key, opts, () => Promise.resolve(1))
    expect(cache.deletePrefix('84532:0xaaa:')).toBe(3)
    expect(cache.size).toBe(2)
  })
})
