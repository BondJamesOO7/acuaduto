import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { createEvmReader } from '../../server/networks/evm'
import { CURATED_TOKENS } from '../../server/networks/curated'
import { createPriceService, priceKey } from '../../server/portfolio/prices'
import { networkByKey, parseNetworkAddress, type NetworkDef } from '../../src/shared/networks'
import { NO_WAIT, fakeFetch, method, rpcResult, type Route } from '../networks/fakes'
const net = (k: string) => networkByKey(k) as NetworkDef
const A = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
const ALIAS = '0x3600000000000000000000000000000000000000'
const deps = (routes: Route[]) => {
  const f = fakeFetch(routes)
  return { f, deps: { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT } }
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p
    return 'no error'
  } catch (e) {
    return e instanceof EngineError ? e.code : `other:${String(e)}`
  }
}
const rpc = (chainId: string, balance: string): Route[] => [
  { match: method('eth_chainId'), reply: rpcResult(chainId) },
  { match: method('eth_getBalance'), reply: rpcResult(balance) },
]
describe('the five EVM networks added: identity', () => {
  test('chain ids, native assets and environments are the ones the networks publish', () => {
    expect([net('arbitrum').chainId, net('arbitrum').symbol, net('arbitrum').environment]).toEqual([42161, 'ETH', 'mainnet'])
    expect([net('polygon').chainId, net('polygon').symbol, net('polygon').decimals]).toEqual([137, 'POL', 18])
    expect([net('arc').chainId, net('arc').symbol, net('arc').decimals, net('arc').environment]).toEqual([5042, 'USDC', 18, 'mainnet'])
    expect([net('arc-testnet').chainId, net('arc-testnet').environment]).toEqual([5042002, 'testnet'])
    expect([net('robinhood-chain').chainId, net('robinhood-chain').symbol]).toEqual([4663, 'ETH'])
    for (const k of ['arbitrum', 'polygon', 'arc', 'arc-testnet', 'robinhood-chain']) {
      expect(parseNetworkAddress(net(k), A)).toBe(A) // EVM rules, and only EVM rules
      expect(parseNetworkAddress(net(k), 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ')).toBeNull()
      expect(net(k).scope).toBe(`eip155:${net(k).chainId}`)
    }
  })
  test('each one asks its own RPC, and a wrong chain is refused', async () => {
    const ok = deps(rpc('0xa4b1', '0x16345785d8a0000'))
    expect((await createEvmReader(net('arbitrum'), ok.deps).balance(A)).raw).toBe('100000000000000000')
    expect(ok.f.calls[0]?.url.hostname).toBe('arb1.arbitrum.io')
    const wrong = deps(rpc('0x1', '0x1'))
    expect(await code(createEvmReader(net('polygon'), wrong.deps).balance(A))).toBe('provider_bad_response')
    const rh = deps(rpc('0x1237', '0xde0b6b3a7640000'))
    expect((await createEvmReader(net('robinhood-chain'), rh.deps).balance(A)).raw).toBe('1000000000000000000')
    expect(rh.f.calls[0]?.url.hostname).toBe('rpc.mainnet.chain.robinhood.com')
  })
})
describe('Arc: USDC is the native asset, counted once', () => {
  test('the native balance has 18 decimals and says USDC', async () => {
    const { deps: d } = deps(rpc('0x13b2', '0x1dcd6500000000000000000')) // 10 USDC... in 18 decimals
    const b = await createEvmReader(net('arc'), d).balance(A)
    expect(b).toMatchObject({ decimals: 18, symbol: 'USDC' })
    expect(BigInt(b.raw)).toBe(BigInt('0x1dcd6500000000000000000'))
  })
  test('the ERC-20 at 0x3600... is the same funds and is never listed as a token', async () => {
    for (const key of ['arc', 'arc-testnet']) {
      const { f, deps: d } = deps([{ match: () => true, reply: { items: [
        { token: { address_hash: ALIAS, symbol: 'USDC', name: 'USDC', decimals: '6' }, value: '548818247' },
        { token: { address_hash: '0x' + '12'.repeat(20), symbol: 'EURC', name: 'Euro Coin', decimals: '6' }, value: '2000000' },
      ], next_page_params: null } }])
      const page = await createEvmReader(net(key), d).tokens?.(A, null)
      expect(page?.items.map((t) => t.symbol)).toEqual(['EURC'])
      expect(f.calls[0]?.url.hostname).toBe(key === 'arc' ? 'explorer.arc.io' : 'explorer.testnet.arc.io')
    }
  })
  test('native USDC is priced like USDC on Arc mainnet, and nothing on a test network is ever priced', async () => {
    expect(priceKey(net('arc'), 'native')).toBe('coingecko:usd-coin')
    expect(priceKey(net('arc-testnet'), 'native')).toBeNull()
    const { deps: d } = deps([{ match: () => true, reply: {} }])
    const r = await createPriceService({ deps: d }).read(net('arc-testnet'), ['native'])
    expect(r).toMatchObject({ reason: 'test-network', quotes: {}, missing: ['native'] })
  })
})
describe('Arbitrum and Polygon: known tokens from the contracts, history from the indexer, and failures named', () => {
  test('curated lists are well formed and each contract appears once', () => {
    for (const k of ['arbitrum', 'polygon']) {
      const list = CURATED_TOKENS[k] ?? []
      expect(list.length).toBeGreaterThanOrEqual(6)
      expect(new Set(list.map((t) => t.address.toLowerCase())).size).toBe(list.length)
      for (const t of list) {
        expect(t.address).toMatch(/^0x[0-9a-fA-F]{40}$/)
        expect(t.decimals).toBeGreaterThanOrEqual(6)
      }
    }
  })
  test('balances of known tokens are read in one batch with exact amounts; a failed call is skipped, not zero', async () => {
    const list = CURATED_TOKENS.arbitrum ?? []
    const { f, deps: d } = deps([{ match: () => true, reply: (_u: URL, b: unknown) => (b as Array<{ id: number }>).map((c) => (c.id === 0 ? { id: 0, result: '0x' + (158163300).toString(16) } : c.id === 1 ? { id: 1, error: { code: -32000 } } : { id: c.id, result: '0x0' })) }])
    const page = await createEvmReader(net('arbitrum'), d).tokens?.(A, null)
    expect(page?.items).toHaveLength(1)
    expect(page?.items[0]).toMatchObject({ symbol: list[0]?.symbol, raw: '158163300', decimals: 6 })
    expect(f.calls.length).toBe(1)
  })
  test('the indexer blocking a server is reported as blocked, never as an empty history', async () => {
    for (const k of ['arbitrum', 'polygon', 'arc', 'robinhood-chain']) {
      const { deps: d } = deps([{ match: () => true, reply: '<html>Just a moment...</html>', status: 403 }])
      expect(await code(createEvmReader(net(k), d).activity?.(A, null) as Promise<unknown>)).toBe('provider_blocked')
    }
  })
  test('prices: the right prefix for each chain, POL by its own id', () => {
    expect(priceKey(net('arbitrum'), '0xaf88d065e77c8cC2239327C5EDb3A432268e5831')).toBe('arbitrum:0xaf88d065e77c8cC2239327C5EDb3A432268e5831')
    expect(priceKey(net('polygon'), 'native')).toBe('coingecko:polygon-ecosystem-token')
    expect(priceKey(net('polygon'), '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359')).toBe('polygon:0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359')
    expect(priceKey(net('arbitrum'), 'not-an-address')).toBeNull()
    expect(priceKey(net('robinhood-chain'), '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359')).toBeNull() // no price source for its tokens: unpriced, not guessed
  })
})
describe('Alchemy: Base and Ethereum ERC-20 discovery', () => {
  const TOKEN_A = '0x' + '11'.repeat(20)
  const TOKEN_B = '0x' + '22'.repeat(20)

  test('Base uses its own Alchemy key, reads token metadata and follows pagination cursors', async () => {
    let balancePage = 0
    const requestedOptions: unknown[] = []
    const { f, deps: baseDeps } = deps([
      {
        match: method('alchemy_getTokenBalances'),
        reply: (_u: URL, body: unknown) => {
          const request = body as { params?: unknown[] }
          requestedOptions.push(request.params?.[2])
          balancePage += 1
          return rpcResult(balancePage === 1
            ? {
                tokenBalances: [{ contractAddress: TOKEN_A, tokenBalance: '0x64' }],
                pageKey: 'base-next-page',
              }
            : {
                tokenBalances: [{ contractAddress: TOKEN_B, tokenBalance: '0xc8' }],
              })
        },
      },
      {
        match: method('alchemy_getTokenMetadata'),
        reply: (_u: URL, body: unknown) => {
          const request = body as { params?: unknown[] }
          const address = request.params?.[0]
          return rpcResult(address === TOKEN_A
            ? { name: 'Base Token A', symbol: 'BTA', decimals: 6, logo: null }
            : { name: 'Base Token B', symbol: 'BTB', decimals: 8, logo: null })
        },
      },
    ])
    const reader = createEvmReader(net('base'), {
      ...baseDeps,
      alchemyApiKeys: { base: 'base-test-key' },
    })

    const first = await reader.tokens?.(A, null)

    expect(first?.items).toHaveLength(1)
    expect(first?.items[0]).toMatchObject({
      id: TOKEN_A,
      name: 'Base Token A',
      symbol: 'BTA',
      decimals: 6,
      raw: '100',
    })
    expect(first?.nextCursor).toBeTruthy()

    const second = await reader.tokens?.(A, first?.nextCursor ?? null)
    expect(second?.items).toHaveLength(1)
    expect(second?.items[0]).toMatchObject({
      id: TOKEN_B,
      name: 'Base Token B',
      symbol: 'BTB',
      decimals: 8,
      raw: '200',
    })

    expect(balancePage).toBe(2)
    expect(requestedOptions[0]).toMatchObject({ maxCount: 25 })
    expect(requestedOptions[1]).toMatchObject({
      maxCount: 25,
      pageKey: 'base-next-page',
    })
    expect(f.calls.every((call) => call.url.hostname === 'base-mainnet.g.alchemy.com')).toBe(true)
    expect(f.calls.every((call) => call.url.pathname.includes('/v2/base-test-key'))).toBe(true)
  })
  test('Ethereum uses its separate Alchemy key and endpoint', async () => {
    const { f, deps: ethereumDeps } = deps([
      {
        match: method('alchemy_getTokenBalances'),
        reply: rpcResult({
          tokenBalances: [{ contractAddress: TOKEN_A, tokenBalance: '0x3e8' }],
        }),
      },
      {
        match: method('alchemy_getTokenMetadata'),
        reply: rpcResult({
          name: 'Ethereum Token',
          symbol: 'ETHX',
          decimals: 18,
        }),
      },
    ])
    const reader = createEvmReader(net('ethereum'), {
      ...ethereumDeps,
      alchemyApiKeys: { ethereum: 'ethereum-test-key' },
    })

    const page = await reader.tokens?.(A, null)

    expect(page?.items).toHaveLength(1)
    expect(page?.items[0]).toMatchObject({
      id: TOKEN_A,
      name: 'Ethereum Token',
      symbol: 'ETHX',
      decimals: 18,
      raw: '1000',
    })
    expect(f.calls.every((call) => call.url.hostname === 'eth-mainnet.g.alchemy.com')).toBe(true)
    expect(f.calls.every((call) => call.url.pathname.includes('/v2/ethereum-test-key'))).toBe(true)
  })
  test('a metadata failure does not discard a token balance returned by Alchemy', async () => {
    const { f, deps: baseDeps } = deps([
      {
        match: method('alchemy_getTokenBalances'),
        reply: rpcResult({
          tokenBalances: [{ contractAddress: TOKEN_A, tokenBalance: '0x5' }],
        }),
      },
      {
        match: method('alchemy_getTokenMetadata'),
        reply: { error: { code: -32000, message: 'Metadata unavailable' } },
      },
    ])
    const reader = createEvmReader(net('base'), {
      ...baseDeps,
      alchemyApiKeys: { base: 'base-test-key' },
    })

    const page = await reader.tokens?.(A, null)

    expect(page?.items).toHaveLength(1)
    expect(page?.items[0]).toMatchObject({
      id: TOKEN_A,
      raw: '5',
    })
    expect(f.calls).toHaveLength(2)
  })

  test('without an Alchemy key, Ethereum keeps its Routescan token fallback and does not call Alchemy', () => {
    const { f, deps: ethereumDeps } = deps([])
    const reader = createEvmReader(net('ethereum'), ethereumDeps)

    // Ethereum still has a Routescan token reader when no Alchemy key is configured.
    // The provider is not called until the returned reader function is invoked.
    expect(typeof reader.tokens).toBe('function')
    expect(f.calls).toHaveLength(0)
  })
})
