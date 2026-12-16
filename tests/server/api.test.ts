import { describe, expect, test } from 'bun:test'
import { createWalletEngine } from '../../server/engine/engine'
import { balanceSpec, overviewSpec, tokensSpec, transactionsSpec } from '../../server/engine/endpoints'
import { EngineError } from '../../server/engine/errors'
import { createWalletHandler, type Req, type Res, type Runtime } from '../../server/engine/handler'
import { RateLimiter } from '../../server/engine/limits'
import { parseWalletQuery } from '../../server/engine/validate'
import { encodeCursor } from '../../server/engine/cursor'
import type { BlockscoutPort } from '../../server/engine/providers/blockscout'
import { OTHER, WALLET, page, tokenRow, transferRow, txRow } from '../fixtures/blockscout'

function call(handler: (req: Req, res: Res) => Promise<void>, req: Req) {
  const out = { status: 0, body: undefined as unknown, headers: {} as Record<string, string> }
  const res: Res = {
    status(code) {
      out.status = code
      return res
    },
    setHeader(name, value) {
      out.headers[name.toLowerCase()] = value
    },
    json(body) {
      out.body = body
    },
  }
  return handler(req, res).then(() => out)
}

function runtime(over: { balance?: () => Promise<bigint>; blockscout?: Partial<BlockscoutPort> | null; limit?: number } = {}): Runtime {
  const blockscout: BlockscoutPort | null =
    over.blockscout === null
      ? null
      : {
          listTokens: () => Promise.resolve(page([tokenRow()])),
          listTransactions: () => Promise.resolve(page([txRow({ from: OTHER, to: WALLET, value: '1' })])),
          listTokenTransfers: () => Promise.resolve(page([transferRow()])),
          ...over.blockscout,
        }
  return {
    engine: createWalletEngine({ rpc: { getBalance: over.balance ?? (() => Promise.resolve(1n)) }, blockscout }),
    limiter: new RateLimiter(over.limit ?? 100),
  }
}

const get = (query: Req['query'], extra: Partial<Req> = {}): Req => ({ method: 'GET', query, headers: { 'x-forwarded-for': '1.2.3.4' }, ...extra })
const errorCode = (body: unknown) => (body as { error?: { code?: string } }).error?.code

describe('query validation', () => {
  test('accepts a valid address and the supported chain, in every spelling', () => {
    for (const chain of [{}, { chain: 'base-sepolia' }, { chain: 'Base-Sepolia' }, { chainId: '84532' }]) expect(parseWalletQuery({ address: WALLET, ...chain }).address).toBe(WALLET)
  })
  test.each([
    ['no address', {}, 'invalid_address'],
    ['a bad address', { address: '0x123' }, 'invalid_address'],
    ['an address given twice', { address: [WALLET, OTHER] }, 'invalid_parameter'],
    ['another chain by name', { address: WALLET, chain: 'base' }, 'unsupported_chain'],
    ['mainnet by id', { address: WALLET, chainId: '8453' }, 'unsupported_chain'],
    ['ethereum', { address: WALLET, chain: 'ethereum' }, 'unsupported_chain'],
    ['an unknown parameter', { address: WALLET, rpc: 'https://evil.test' }, 'invalid_parameter'],
    ['a url parameter', { address: WALLET, url: 'https://169.254.169.254/' }, 'invalid_parameter'],
    ['a bad refresh value', { address: WALLET, refresh: 'yes' }, 'invalid_parameter'],
  ])('rejects %s', (_name, query, code) => {
    try {
      parseWalletQuery(query)
      throw new Error('should have thrown')
    } catch (error) {
      expect(error).toBeInstanceOf(EngineError)
      expect(String((error as EngineError).code)).toBe(code)
    }
  })
  test('a cursor is only accepted where the endpoint has one, and must decode', () => {
    expect(() => parseWalletQuery({ address: WALLET, cursor: 'abc' })).toThrow()
    expect(() => parseWalletQuery({ address: WALLET, cursor: '%%%' }, { cursor: 'tokens' })).toThrow()
    expect(() => parseWalletQuery({ address: WALLET, cursor: encodeCursor({ t: { block_number: 1 }, r: null }) }, { cursor: 'activity' })).not.toThrow()
    expect(() => parseWalletQuery({ address: WALLET, cursor: encodeCursor({ block_number: 1, 'bad key': 2 }) }, { cursor: 'tokens' })).toThrow()
    expect(() => parseWalletQuery({ address: WALLET, cursor: encodeCursor({ t: null, r: null }) }, { cursor: 'activity' })).toThrow()
    expect(() => parseWalletQuery({ address: WALLET, cursor: 'a'.repeat(2000) }, { cursor: 'tokens' })).toThrow()
  })
})

describe('GET /api/wallet/overview', () => {
  const handler = (rt: Runtime) => createWalletHandler(overviewSpec, () => rt)

  test('answers 200 with every section, and safe headers', async () => {
    const out = await call(handler(runtime()), get({ address: WALLET }))
    expect(out.status).toBe(200)
    expect(out.headers['cache-control']).toBe('no-store')
    expect(out.headers['x-content-type-options']).toBe('nosniff')
    const body = out.body as { address: string; nativeBalance: { status: string }; tokens: { status: string }; activity: { status: string } }
    expect(body.address).toBe(WALLET)
    expect([body.nativeBalance.status, body.tokens.status, body.activity.status]).toEqual(['ok', 'ok', 'ok'])
  })

  test('partial data is still a 200, with the failed section described', async () => {
    const out = await call(handler(runtime({ blockscout: { listTokens: () => Promise.reject(new EngineError('provider_unavailable')) } })), get({ address: WALLET }))
    expect(out.status).toBe(200)
    const body = out.body as { nativeBalance: { status: string }; tokens: { status: string; error: { code: string } }; activity: { status: string } }
    expect(body.nativeBalance.status).toBe('ok')
    expect(body.tokens).toMatchObject({ status: 'error', error: { code: 'provider_unavailable' } })
    expect(body.activity.status).toBe('ok')
  })

  test('answers an error status only when every source failed', async () => {
    const down = () => Promise.reject(new EngineError('provider_timeout'))
    const out = await call(handler(runtime({ balance: down, blockscout: { listTokens: down, listTransactions: down, listTokenTransfers: down } })), get({ address: WALLET }))
    expect(out.status).toBe(504)
    expect(errorCode(out.body)).toBe('provider_timeout')
  })

  test('an invalid address is 400 and never reaches a provider', async () => {
    let called = 0
    const rt = runtime({ balance: () => ((called += 1), Promise.resolve(1n)) })
    const out = await call(handler(rt), get({ address: 'nope' }))
    expect(out.status).toBe(400)
    expect(errorCode(out.body)).toBe('invalid_address')
    expect(called).toBe(0)
  })

  test('an unsupported network is 400 unsupported_chain', async () => {
    const out = await call(handler(runtime()), get({ address: WALLET, chainId: '1' }))
    expect(out.status).toBe(400)
    expect(errorCode(out.body)).toBe('unsupported_chain')
  })

  test.each(['POST', 'PUT', 'DELETE', 'PATCH'])('%s is 405 with an Allow header', async (method) => {
    const out = await call(handler(runtime()), get({ address: WALLET }, { method }))
    expect(out.status).toBe(405)
    expect(out.headers.allow).toBe('GET')
  })

  test('a client over the limit gets 429 with Retry-After, and others are not affected', async () => {
    const rt = runtime({ limit: 2 })
    const h = handler(rt)
    await call(h, get({ address: WALLET }))
    await call(h, get({ address: WALLET }))
    const blocked = await call(h, get({ address: WALLET }))
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
    const other = await call(h, get({ address: WALLET }, { headers: { 'x-forwarded-for': '9.9.9.9' } }))
    expect(other.status).toBe(200)
  })

  test('an unexpected failure is a generic 500 that leaks nothing', async () => {
    const rt = runtime()
    const boom = createWalletHandler({ run: () => Promise.reject(new Error('db password=hunter2 at /srv/app.ts:12')) }, () => rt)
    const out = await call(boom, get({ address: WALLET }))
    expect(out.status).toBe(500)
    expect(JSON.stringify(out.body)).not.toContain('hunter2')
    expect(JSON.stringify(out.body)).not.toContain('/srv')
    expect(errorCode(out.body)).toBe('internal_error')
  })

  test('repeated and unknown query parameters are refused', async () => {
    const dup = await call(handler(runtime()), get({ address: [WALLET, WALLET] }))
    expect(dup.status).toBe(400)
    const unknown = await call(handler(runtime()), get({ address: WALLET, url: 'http://169.254.169.254/latest' }))
    expect(unknown.status).toBe(400)
  })
})

describe('other endpoints', () => {
  test('balance returns the section, and an RPC failure is a 5xx with a code', async () => {
    const ok = await call(createWalletHandler(balanceSpec, () => runtime({ balance: () => Promise.resolve(3n * 10n ** 18n) })), get({ address: WALLET }))
    expect(ok.status).toBe(200)
    expect(ok.body).toMatchObject({ status: 'ok', data: { formatted: '3' } })
    const bad = await call(createWalletHandler(balanceSpec, () => runtime({ balance: () => Promise.reject(new EngineError('provider_rate_limited')) })), get({ address: WALLET }))
    expect(bad.status).toBe(503)
    expect(errorCode(bad.body)).toBe('provider_rate_limited')
  })

  test('tokens and transactions return their sections, and disabled indexer is a clear 503', async () => {
    const tokens = await call(createWalletHandler(tokensSpec, () => runtime()), get({ address: WALLET }))
    expect(tokens.body).toMatchObject({ status: 'ok', source: 'blockscout', data: { items: [{ symbol: 'TUSD' }] } })
    const activity = await call(createWalletHandler(transactionsSpec, () => runtime()), get({ address: WALLET }))
    expect(activity.body).toMatchObject({ status: 'ok' })
    const off = await call(createWalletHandler(tokensSpec, () => runtime({ blockscout: null })), get({ address: WALLET }))
    expect(off.status).toBe(503)
    expect(errorCode(off.body)).toBe('provider_disabled')
  })

  test('the balance endpoint refuses a cursor, the tokens endpoint accepts one', async () => {
    const cursor = encodeCursor({ block_number: 5 })
    expect((await call(createWalletHandler(balanceSpec, () => runtime()), get({ address: WALLET, cursor }))).status).toBe(400)
    expect((await call(createWalletHandler(tokensSpec, () => runtime()), get({ address: WALLET, cursor }))).status).toBe(200)
  })
})
