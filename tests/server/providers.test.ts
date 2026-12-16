import { describe, expect, test } from 'bun:test'
import { loadConfig } from '../../server/engine/config'
import { EngineError } from '../../server/engine/errors'
import { BLOCKSCOUT_CENTRAL, BLOCKSCOUT_PUBLIC, createBlockscout } from '../../server/engine/providers/blockscout'
import { createRpc, mapRpcError } from '../../server/engine/rpc'
import { WALLET, page } from '../fixtures/blockscout'
import { rejectionCode } from '../fixtures/helpers'

const w = WALLET as `0x${string}`
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

function recorder(response: () => Response) {
  const calls: URL[] = []
  const fetchImpl = ((input: URL | string) => {
    calls.push(new URL(String(input)))
    return Promise.resolve(response())
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

describe('Blockscout adapter', () => {
  test('without a key it calls the public Base Sepolia instance, with the right paths and parameters', async () => {
    const r = recorder(() => json(page([])))
    const bs = createBlockscout({ timeoutMs: 1000, fetchImpl: r.fetchImpl })
    await bs.listTokens(w, null)
    await bs.listTransactions(w, null)
    await bs.listTokenTransfers(w, null)
    expect(r.calls.map((u) => `${u.origin}${u.pathname}`)).toEqual([
      `${BLOCKSCOUT_PUBLIC}/addresses/${WALLET}/tokens`.replace('/api/v2', '/api/v2'),
      `${BLOCKSCOUT_PUBLIC}/addresses/${WALLET}/transactions`,
      `${BLOCKSCOUT_PUBLIC}/addresses/${WALLET}/token-transfers`,
    ])
    expect(r.calls[0].searchParams.get('type')).toBe('ERC-20')
    expect(r.calls[0].searchParams.has('apikey')).toBe(false)
  })

  test('passes the cursor parameters on, and nothing else from the client', async () => {
    const r = recorder(() => json(page([])))
    await createBlockscout({ timeoutMs: 1000, fetchImpl: r.fetchImpl }).listTransactions(w, { block_number: 10, index: 2 })
    expect(r.calls[0].searchParams.get('block_number')).toBe('10')
    expect(r.calls[0].searchParams.get('index')).toBe('2')
    expect(r.calls[0].hostname).toBe('base-sepolia.blockscout.com')
  })

  test('with a key it uses the central API for chain 84532, and the key is never in an error', async () => {
    const ok = recorder(() => json(page([])))
    await createBlockscout({ apiKey: 'SECRET-KEY', timeoutMs: 1000, fetchImpl: ok.fetchImpl }).listTokens(w, null)
    expect(ok.calls[0].href.startsWith(`${BLOCKSCOUT_CENTRAL}/addresses/`)).toBe(true)
    expect(ok.calls[0].searchParams.get('apikey')).toBe('SECRET-KEY')

    const bad = recorder(() => json({ x: 1 }, 500))
    try {
      await createBlockscout({ apiKey: 'SECRET-KEY', timeoutMs: 1000, fetchImpl: bad.fetchImpl }).listTokens(w, null)
      throw new Error('should have failed')
    } catch (error) {
      expect(error).toBeInstanceOf(EngineError)
      expect(JSON.stringify(error)).not.toContain('SECRET-KEY')
      expect((error as Error).message).not.toContain('SECRET-KEY')
    }
  })

  test('an address the indexer does not know (404) is an empty list, not a failure', async () => {
    const r = recorder(() => json({ message: 'Not found' }, 404))
    const result = await createBlockscout({ timeoutMs: 1000, fetchImpl: r.fetchImpl }).listTokens(w, null)
    expect(result).toEqual({ items: [], next_page_params: null })
  })

  test('other errors are passed up as EngineError', async () => {
    const r = recorder(() => json({}, 429))
    expect(await rejectionCode(createBlockscout({ timeoutMs: 1000, fetchImpl: r.fetchImpl }).listTokens(w, null))).toBe('provider_rate_limited')
  })
})

describe('RPC reader', () => {
  test('reads the balance as a bigint wei value', async () => {
    const rpc = createRpc({ url: undefined, timeoutMs: 1000, client: { getBalance: () => Promise.resolve(1_500_000_000_000_000_000n) } })
    expect(await rpc.getBalance(w)).toBe(1_500_000_000_000_000_000n)
  })

  test('maps timeouts, rate limits and other failures to safe codes', () => {
    expect(mapRpcError(Object.assign(new Error('t'), { name: 'TimeoutError' })).code).toBe('provider_timeout')
    expect(mapRpcError(Object.assign(new Error('r'), { status: 429 })).code).toBe('provider_rate_limited')
    expect(mapRpcError(Object.assign(new Error('f'), { status: 403 })).code).toBe('provider_blocked')
    expect(mapRpcError(new Error('anything https://secret.example/key')).code).toBe('provider_unavailable')
  })

  test('a failing client surfaces as an EngineError without the original message', async () => {
    const rpc = createRpc({ url: undefined, timeoutMs: 1000, client: { getBalance: () => Promise.reject(new Error('https://rpc.example/KEY123 refused')) } })
    try {
      await rpc.getBalance(w)
      throw new Error('should have failed')
    } catch (error) {
      expect(error).toBeInstanceOf(EngineError)
      expect((error as Error).message).not.toContain('KEY123')
    }
  })
})

describe('loadConfig', () => {
  test('defaults: indexer on, no private RPC, no key', () => {
    expect(loadConfig({})).toMatchObject({ rpcUrl: undefined, blockscoutEnabled: true, blockscoutApiKey: undefined, rateLimitPerMinute: 60, providerTimeoutMs: 8000 })
  })
  test('accepts only https RPC URLs without credentials, and ignores the rest', () => {
    expect(loadConfig({ BASE_SEPOLIA_RPC_URL: 'https://rpc.example.test/v1' }).rpcUrl).toBe('https://rpc.example.test/v1')
    for (const bad of ['http://rpc.example.test', 'https://user:pw@rpc.example.test', 'not a url', 'javascript:alert(1)', '']) expect(loadConfig({ BASE_SEPOLIA_RPC_URL: bad }).rpcUrl).toBeUndefined()
  })
  test('the indexer can be turned off and numbers are bounded', () => {
    expect(loadConfig({ BLOCKSCOUT_ENABLED: 'false' }).blockscoutEnabled).toBe(false)
    expect(loadConfig({ WALLET_RATE_LIMIT_PER_MINUTE: '9999999' }).rateLimitPerMinute).toBe(60)
    expect(loadConfig({ PROVIDER_TIMEOUT_MS: '500000' }).providerTimeoutMs).toBe(8000)
    expect(loadConfig({ PROVIDER_TIMEOUT_MS: '2500' }).providerTimeoutMs).toBe(2500)
  })
})
