import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { createNetworkRuntime, networkEndpoint, parseRead } from '../../server/networks/endpoint'
import { createNetworkService } from '../../server/networks/service'
import type { NetworkReader } from '../../server/networks/types'
import type { ActivityPage, TokensPage } from '../../src/shared/networkData'
import { networkByKey, type NetworkDef } from '../../src/shared/networks'
import { get } from '../fixtures/api'

const net = (key: string) => networkByKey(key) as NetworkDef
const EVM = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
const SOL = 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ'
const ADA = 'addr1qya5uyw03aqtumt37fwltcywdwgm6eyetsx2xv88e2azxqgnydhmxm3wvy52zd2r9zts467ddv450qknnnmztu0mrenqp0a56h'

/** A reader that records every call, so a test can see what was asked of a source. */
function reader(label: string, over: Partial<NetworkReader> = {}) {
  const calls: string[] = []
  const r: NetworkReader = {
    balance: (a) => (calls.push(`balance:${a}`), Promise.resolve({ raw: label === 'a' ? '1' : '2', decimals: 18, symbol: 'ETH' })),
    tokens: (a, c) => (calls.push(`tokens:${a}:${c}`), Promise.resolve({ items: [], nextCursor: null } satisfies TokensPage)),
    activity: (a, c) => (calls.push(`activity:${a}:${c}`), Promise.resolve({ items: [], nextCursor: null, coverage: 'x' } satisfies ActivityPage)),
    ...over,
  }
  return { r, calls }
}

describe('[fixture] the network service keeps every account and network apart', () => {
  test('the same EVM address on two networks is two accounts: two reads, two answers, two scopes', async () => {
    const eth = reader('a')
    const avax = reader('b')
    const service = createNetworkService({ readerFor: (n) => (n.key === 'ethereum' ? eth.r : avax.r) })
    const a = await service.read(net('ethereum'), EVM, 'balance', null)
    const b = await service.read(net('avalanche'), EVM, 'balance', null)
    expect(a.result).toMatchObject({ status: 'ok', data: { raw: '1' } })
    expect(b.result).toMatchObject({ status: 'ok', data: { raw: '2' } })
    expect([a.network.scope, b.network.scope]).toEqual(['eip155:1', 'eip155:43114'])
    expect(eth.calls).toHaveLength(1)
    expect(avax.calls).toHaveLength(1)
  })

  test('a repeat is served from the short cache of THAT network and address only', async () => {
    const eth = reader('a')
    const service = createNetworkService({ readerFor: () => eth.r })
    await service.read(net('ethereum'), EVM, 'balance', null)
    await service.read(net('ethereum'), EVM, 'balance', null)
    await service.read(net('ethereum'), EVM.toLowerCase(), 'balance', null) // the same EVM account
    expect(eth.calls).toHaveLength(1)
    await service.read(net('ethereum-sepolia'), EVM, 'balance', null) // another network
    await service.read(net('ethereum'), '0x' + '1'.repeat(40), 'balance', null) // another address
    expect(eth.calls).toHaveLength(3)
  })

  test('for non EVM families the address is case sensitive: different case is a different account', async () => {
    const sol = reader('a')
    const service = createNetworkService({ readerFor: () => sol.r })
    await service.read(net('solana'), SOL, 'balance', null)
    await service.read(net('solana'), SOL.toLowerCase(), 'balance', null)
    expect(sol.calls).toHaveLength(2)
  })

  test('requests that arrive together share one read', async () => {
    let n = 0
    const slow = reader('a', { balance: async () => (n++, await new Promise((r) => setTimeout(r, 20)), { raw: '1', decimals: 18, symbol: 'ETH' }) })
    const service = createNetworkService({ readerFor: () => slow.r })
    await Promise.all([1, 2, 3, 4].map(() => service.read(net('ethereum'), EVM, 'balance', null)))
    expect(n).toBe(1)
  })

  test('a failure is an error section with a named reason, never an empty or zero answer, and it is not kept', async () => {
    let fail = true
    const flaky = reader('a', { balance: () => (fail ? Promise.reject(new EngineError('provider_rate_limited')) : Promise.resolve({ raw: '5', decimals: 18, symbol: 'ETH' })) })
    const service = createNetworkService({ readerFor: () => flaky.r })
    const first = await service.read(net('ethereum'), EVM, 'balance', null)
    expect(first.result).toEqual({ status: 'error', error: { code: 'provider_rate_limited' } })
    fail = false
    expect((await service.read(net('ethereum'), EVM, 'balance', null)).result).toMatchObject({ status: 'ok', data: { raw: '5' } })
    const odd = createNetworkService({ readerFor: () => reader('a', { balance: () => Promise.reject(new Error('https://secret.example?key=abc')) }).r })
    expect(JSON.stringify((await odd.read(net('ethereum'), EVM, 'balance', null)).result)).not.toMatch(/secret|key=abc/)
  })

  test('sections are independent: a failing token list does not hide the balance or the activity', async () => {
    const r = reader('a', { tokens: () => Promise.reject(new EngineError('provider_timeout')) })
    const service = createNetworkService({ readerFor: () => r.r })
    const [b, t, a] = await Promise.all((['balance', 'tokens', 'activity'] as const).map((s) => service.read(net('ethereum'), EVM, s, null)))
    expect([b.result.status, t.result.status, a.result.status]).toEqual(['ok', 'error', 'ok'])
  })

  test('a capability the network does not offer is answered "unsupported" with the reason, without calling the source', async () => {
    const r = reader('a')
    const service = createNetworkService({ readerFor: () => r.r })
    const res = await service.read(net('bnb'), EVM, 'activity', null)
    expect(res.result.status).toBe('unsupported')
    expect(res.result.status === 'unsupported' && res.result.reason.length).toBeGreaterThan(5)
    expect(r.calls).toHaveLength(0)
  })

  test('an explicit refresh reads again, but not within a few seconds of the last reading', async () => {
    let t = 1_000_000
    const r = reader('a')
    const service = createNetworkService({ readerFor: () => r.r, now: () => t })
    await service.read(net('ethereum'), EVM, 'balance', null)
    t += 2000
    await service.read(net('ethereum'), EVM, 'balance', null, true)
    expect(r.calls).toHaveLength(1)
    t += 4000
    await service.read(net('ethereum'), EVM, 'balance', null, true)
    expect(r.calls).toHaveLength(2)
    t += 40_000
    await service.read(net('ethereum'), EVM, 'balance', null)
    expect(r.calls).toHaveLength(3)
  })
})

describe('[fixture] the endpoint validates by family, and the client controls nothing sensitive', () => {
  const make = () => {
    const r = reader('a')
    const runtime = createNetworkRuntime({}, createNetworkService({ readerFor: () => r.r }))
    return { handler: networkEndpoint(() => runtime), r }
  }
  const q = (over: Record<string, string | string[]> = {}) => ({ network: 'ethereum', address: EVM, section: 'balance', ...over })

  test('a good request answers with the network, its scope, the native address and the section', async () => {
    const { handler } = make()
    const out = await get(handler, q())
    expect(out.status).toBe(200)
    expect(out.body).toMatchObject({ network: { key: 'ethereum', scope: 'eip155:1', family: 'evm' }, address: EVM, section: 'balance', result: { status: 'ok' } })
    expect(out.headers['cache-control']).toBe('no-store')
  })

  test('the address must be of the network\'s own family; nothing is converted, nothing is read', async () => {
    const { handler, r } = make()
    const cases: Array<[Record<string, string>, string]> = [
      [{ network: 'solana', address: EVM }, 'invalid_address'],
      [{ network: 'ethereum', address: SOL }, 'invalid_address'],
      [{ network: 'cardano', address: SOL }, 'invalid_address'],
      [{ network: 'sui', address: EVM }, 'invalid_address'],
      [{ network: 'cardano', address: ADA.slice(0, -1) + 'x' }, 'invalid_address'],
      [{ network: 'ethereum', address: '' }, 'invalid_address'],
    ]
    for (const [over, code] of cases) {
      const out = await get(handler, q(over))
      expect([JSON.stringify(over), out.status, out.body.error?.code]).toEqual([JSON.stringify(over), 400, code])
    }
    expect(r.calls).toHaveLength(0)
  })

  test('only networks of the registry that can be read; Base Sepolia belongs to the wallet engine; unknown keys and ids are refused', async () => {
    const { handler } = make()
    for (const network of ['base-sepolia', 'gnosis', 'zksync', 'linea', '1', 'eip155:1', 'ETHEREUM ', '']) {
      const out = await get(handler, q({ network }))
      expect([network, out.body.error?.code]).toEqual([network, 'unsupported_chain'])
    }
  })

  test('parameters that could steer the server (urls, hosts, keys, models) are refused', async () => {
    const { handler, r } = make()
    for (const extra of [{ url: 'https://evil.example' }, { rpc: 'https://evil.example' }, { host: 'evil.example' }, { apiKey: 'k' }, { baseUrl: 'x' }, { chain: 'solana' }] as Array<Record<string, string>>) {
      const out = await get(handler, q(extra))
      expect([JSON.stringify(extra), out.body.error?.code]).toEqual([JSON.stringify(extra), 'invalid_parameter'])
    }
    expect((await get(handler, q({ address: [EVM, EVM] }))).body.error?.code).toBe('invalid_parameter')
    expect((await get(handler, { network: ['ethereum', 'solana'], address: EVM, section: 'balance' })).body.error?.code).toBe('invalid_parameter')
    expect(r.calls).toHaveLength(0)
  })

  test('section, cursor and refresh are checked; a balance has no pages', async () => {
    const { handler } = make()
    expect((await get(handler, q({ section: 'secrets' }))).body.error?.code).toBe('invalid_parameter')
    expect((await get(handler, { network: 'ethereum', address: EVM })).body.error?.code).toBe('invalid_parameter')
    expect((await get(handler, q({ cursor: 'abc' }))).body.error?.code).toBe('invalid_parameter')
    expect((await get(handler, q({ section: 'activity', cursor: '!!' }))).body.error?.code).toBe('invalid_parameter')
    expect((await get(handler, q({ refresh: 'maybe' }))).body.error?.code).toBe('invalid_parameter')
    expect((await get(handler, q({ section: 'activity' }))).status).toBe(200)
  })

  test('reads only: other methods are refused, and a client that asks too often is slowed', async () => {
    const r = reader('a')
    const runtime = createNetworkRuntime({ INTELLIGENCE_RATE_LIMIT_PER_MINUTE: '3' }, createNetworkService({ readerFor: () => r.r }))
    const handler = networkEndpoint(() => runtime)
    expect((await (await import('../fixtures/api')).call(handler, { method: 'POST', body: {}, headers: { 'content-type': 'application/json' } })).status).toBe(405)
    const h = { 'x-forwarded-for': '9.9.9.9' }
    for (let i = 0; i < 3; i++) expect((await get(handler, q(), h)).status).toBe(200)
    const blocked = await get(handler, q(), h)
    expect([blocked.status, blocked.body.error?.code]).toEqual([429, 'rate_limited'])
  })

  test('parseRead returns the registry\'s own definition and the normalised address', () => {
    const p = parseRead(q({ address: EVM.toLowerCase() }))
    expect(p.net.key).toBe('ethereum')
    expect(p.address).toBe(EVM)
    expect(parseRead({ network: 'sui', address: ('0x' + 'A'.repeat(64)), section: 'tokens' }).address).toBe('0x' + 'a'.repeat(64))
  })
})
