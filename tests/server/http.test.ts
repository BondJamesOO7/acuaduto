import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { fetchJson } from '../../server/engine/http'

const HOSTS = ['api.example.test'] as const
const url = (path = '/x') => new URL(`https://api.example.test${path}`)
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init })
const opts = (fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) => ({ allowedHosts: HOSTS, timeoutMs: 50, fetchImpl, ...extra })

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    return 'no error'
  } catch (error) {
    return error instanceof EngineError ? error.code : 'not an EngineError'
  }
}

describe('fetchJson', () => {
  test('returns parsed JSON and never follows redirects', async () => {
    let seen: RequestInit | undefined
    const fake = ((_u: unknown, init?: RequestInit) => {
      seen = init
      return Promise.resolve(json({ ok: 1 }))
    }) as unknown as typeof fetch
    expect(await fetchJson(url(), opts(fake))).toEqual({ ok: 1 })
    expect(seen?.redirect).toBe('error')
    expect(seen?.method).toBe('GET')
  })

  test.each([
    ['http (not https)', new URL('http://api.example.test/x')],
    ['a host that is not allowed', new URL('https://evil.test/x')],
    ['credentials in the URL', new URL('https://user:pw@api.example.test/x')],
    ['a custom port', new URL('https://api.example.test:8443/x')],
  ])('refuses %s without calling the network', async (_name, target) => {
    let called = false
    const fake = (() => {
      called = true
      return Promise.resolve(json({}))
    }) as unknown as typeof fetch
    expect(await codeOf(fetchJson(target, opts(fake)))).toBe('provider_unavailable')
    expect(called).toBe(false)
  })

  test.each([
    [429, 'provider_rate_limited'],
    [403, 'provider_blocked'],
    [401, 'provider_blocked'],
    [504, 'provider_timeout'],
    [500, 'provider_unavailable'],
    [503, 'provider_unavailable'],
    [422, 'provider_bad_response'],
  ])('maps HTTP %i to %s', async (status, code) => {
    const fake = (() => Promise.resolve(new Response('x', { status }))) as unknown as typeof fetch
    expect(await codeOf(fetchJson(url(), opts(fake)))).toBe(code)
  })

  test('times out and reports provider_timeout', async () => {
    const slow = ((_u: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
      })) as unknown as typeof fetch
    expect(await codeOf(fetchJson(url(), opts(slow)))).toBe('provider_timeout')
  })

  test('a network failure becomes provider_unavailable', async () => {
    const down = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch
    expect(await codeOf(fetchJson(url(), opts(down)))).toBe('provider_unavailable')
  })

  test('refuses a response that is not JSON, or is malformed JSON', async () => {
    const html = (() => Promise.resolve(new Response('<html>', { headers: { 'content-type': 'text/html' } }))) as unknown as typeof fetch
    const broken = (() => Promise.resolve(new Response('{oops', { headers: { 'content-type': 'application/json' } }))) as unknown as typeof fetch
    expect(await codeOf(fetchJson(url(), opts(html)))).toBe('provider_bad_response')
    expect(await codeOf(fetchJson(url(), opts(broken)))).toBe('provider_bad_response')
  })

  test('refuses a body over the size cap', async () => {
    const big = (() => Promise.resolve(json({ data: 'x'.repeat(5000) }))) as unknown as typeof fetch
    expect(await codeOf(fetchJson(url(), opts(big, { maxBytes: 1000 })))).toBe('provider_bad_response')
  })

  test('errors never carry the URL, so a key in the query cannot leak', async () => {
    const fake = (() => Promise.resolve(new Response('x', { status: 500 }))) as unknown as typeof fetch
    try {
      await fetchJson(new URL('https://api.example.test/x?apikey=SECRET'), opts(fake))
    } catch (error) {
      expect(String(error)).not.toContain('SECRET')
      expect((error as Error).message).not.toContain('example')
    }
  })
})
