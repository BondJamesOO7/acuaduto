import { describe, expect, test } from 'bun:test'
import { createPositionsService, decimalToRaw } from '../../server/portfolio/positions'
import { createPriceService, priceKey } from '../../server/portfolio/prices'
import { createNetworkRuntime, networkEndpoint } from '../../server/networks/endpoint'
import { createNetworkService } from '../../server/networks/service'
import { createNetworkStatsService } from '../../server/networkStats/service'
import { networkByKey, type NetworkDef } from '../../src/shared/networks'
import { get } from '../fixtures/api'
import { NO_WAIT, fakeFetch, type Route } from '../networks/fakes'

// FIXTURES: answers shaped like the real ones seen while building this (Hyperliquid info API, Sui GraphQL, Koios, DefiLlama prices).
// They prove how answers are READ. That the sources answer is checked by the verification scripts and in production.
const net = (k: string) => networkByKey(k) as NetworkDef
const deps = (routes: Route[]) => {
  const f = fakeFetch(routes)
  return { f, d: { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT } }
}
const NOW = Date.parse('2026-12-20T12:00:00.000Z')
const HL = (type: string, reply: unknown): Route => ({ match: (u, b) => u.hostname === 'api.hyperliquid.xyz' && (b as { type?: string }).type === type, reply })

describe('prices: a missing price is missing, never zero; test networks are never priced', () => {
  test('price keys are built from checked ids only', () => {
    expect(priceKey(net('ethereum'), 'native')).toBe('coingecko:ethereum')
    expect(priceKey(net('base'), 'native')).toBe('coingecko:ethereum')
    expect(priceKey(net('bnb'), '0x55d398326f99059fF775485246999027B3197955')).toBe('bsc:0x55d398326f99059fF775485246999027B3197955')
    expect(priceKey(net('hyperevm'), 'hypercore:HYPE')).toBe('coingecko:hyperliquid')
    expect(priceKey(net('ethereum'), 'hypercore:HYPE')).toBeNull() // HyperCore ids only mean something on HyperEVM
    expect(priceKey(net('hyperevm'), 'hypercore:LICKO')).toBeNull()
    expect(priceKey(net('ethereum'), '0x123')).toBeNull()
    expect(priceKey(net('ethereum'), '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48,evil')).toBeNull()
    expect(priceKey(net('cardano'), 'native')).toBe('coingecko:cardano')
    expect(priceKey(net('cardano'), 'policyname')).toBeNull()
    expect(priceKey(net('ethereum-sepolia'), 'native')).toBeNull()
    expect(priceKey(net('base-sepolia'), 'native')).toBeNull()
  })
  test('one request for all the ids; unknown tokens are missing; low confidence is passed on; the answer is kept briefly', async () => {
    const usdc = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
    const { f, d } = deps([{ match: (u) => u.hostname === 'coins.llama.fi', reply: { coins: { 'coingecko:ethereum': { price: 1532.2, symbol: 'ETH', confidence: 0.99, timestamp: 1797768000 }, [`ethereum:${usdc}`]: { price: 0.9998, symbol: 'USDC', confidence: 0.5 } } } }])
    const svc = createPriceService({ deps: d, now: () => NOW })
    const r = await svc.read(net('ethereum'), ['native', usdc, '0x0000000000000000000000000000000000000001'])
    expect(r.quotes.native).toMatchObject({ usd: 1532.2, symbol: 'ETH', confidence: 0.99 })
    expect(r.quotes[usdc]?.confidence).toBe(0.5)
    expect(r.missing).toEqual(['0x0000000000000000000000000000000000000001'])
    expect(f.calls).toHaveLength(1)
    await svc.read(net('ethereum'), ['native', usdc])
    expect(f.calls).toHaveLength(1)
    expect(r.source).toBe('defillama-coins')
  })
  test('a test network is not looked up at all', async () => {
    const { f, d } = deps([])
    const r = await createPriceService({ deps: d }).read(net('base-sepolia'), ['native'])
    expect(r).toMatchObject({ quotes: {}, missing: ['native'], reason: 'test-network' })
    expect(f.calls).toHaveLength(0)
  })
  test('a source that fails is an error, not an empty price list', async () => {
    const { d } = deps([{ match: () => true, reply: {}, status: 500 }])
    let failed = false
    try {
      await createPriceService({ deps: d }).read(net('ethereum'), ['native'])
    } catch {
      failed = true
    }
    expect(failed).toBe(true)
  })
})

describe('positions: staking lives where the chain keeps it', () => {
  test('exact amounts: no float, no lost digits', () => {
    expect(decimalToRaw('10021.89221627', 8)).toBe('1002189221627')
    expect(decimalToRaw('1.0', 8)).toBe('100000000')
    expect(decimalToRaw('0.000000001', 8)).toBeNull() // would lose a digit
    expect(decimalToRaw('12345678901234567890.12345678', 8)).toBe('1234567890123456789012345678')
    expect(decimalToRaw('abc', 8)).toBeNull()
    expect(decimalToRaw(undefined, 8)).toBeNull()
  })
  test('HYPE: delegation and validator, the staking balance not delegated, pending withdrawals, recent rewards (shown, not added again) and the HyperCore spot balances', async () => {
    const V = '0x000000000056f99d36b6f2e0c51fd41496bbacb8'
    const { d } = deps([
      HL('delegatorSummary', { delegated: '10021.89221627', undelegated: '1.0', totalPendingWithdrawal: '135.0', nPendingWithdrawals: 2 }),
      HL('delegations', [{ validator: V, amount: '10021.89221627', lockedUntilTimestamp: 1735499637888 }]),
      HL('delegatorRewards', [{ time: NOW - 86_400_000, source: 'delegation', totalAmount: '0.58952511' }, { time: NOW - 2 * 86_400_000, source: 'commission', totalAmount: '15.72332814' }, { time: NOW - 90 * 86_400_000, source: 'delegation', totalAmount: '99' }]),
      HL('spotClearinghouseState', { balances: [{ coin: 'USDC', token: 0, total: '36.0', hold: '0.0' }, { coin: 'HYPE', token: 150, total: '1.0', hold: '0.0' }, { coin: 'ZERO', token: 9, total: '0.0', hold: '0.0' }, { coin: 'bad coin!', token: 1, total: '5', hold: '0' }] }),
    ])
    const r = await createPositionsService({ deps: d, now: () => NOW }).read(net('hyperevm'), '0xc0657232f066e63e0e4fd099b46a5ed40abd96e1')
    expect(r.result.status).toBe('ok')
    const positions = r.result.status === 'ok' ? r.result.data.positions : []
    const by = (kind: string) => positions.filter((p) => p.kind === kind)
    expect(by('delegated')).toHaveLength(1)
    expect(by('delegated')[0]).toMatchObject({ raw: '1002189221627', layer: 'hypercore', protocol: 'hyperliquid-staking', counted: true, details: { validator: V, lockedUntil: new Date(1735499637888).toISOString() } })
    expect(by('undelegated')[0]?.raw).toBe('100000000')
    expect(by('pending-withdrawal')[0]).toMatchObject({ raw: '13500000000', details: { count: 2 } })
    // 0.58952511 + 15.72332814 in the last 30 days; the 90-day-old one is out. Rewards are already inside the staking balance.
    expect(by('rewards')[0]).toMatchObject({ raw: '1631285325', counted: false, details: { periodDays: 30 } })
    expect(by('spot').map((p) => `${p.symbol}=${p.raw}`)).toEqual(['USDC=3600000000', 'HYPE=100000000'])
    expect(positions.every((p) => p.networkKey === 'hyperevm')).toBe(true)
    expect(r.result.status === 'ok' && r.result.data.notes).toContain('withdrawal-dates-not-given')
  })
  test('an address with nothing staked is an empty list from a source that answered, which is different from an error', async () => {
    const { d } = deps([HL('delegatorSummary', { delegated: '0.0', undelegated: '0.0', totalPendingWithdrawal: '0.0', nPendingWithdrawals: 0 }), HL('delegations', []), HL('delegatorRewards', []), HL('spotClearinghouseState', { balances: [] })])
    expect((await createPositionsService({ deps: d }).read(net('hyperevm'), '0x' + '1'.repeat(40))).result).toEqual({ status: 'ok', data: { positions: [], notes: ['withdrawal-dates-not-given'] } })
    const failing = deps([{ match: () => true, reply: {}, status: 503 }])
    expect((await createPositionsService({ deps: failing.d }).read(net('hyperevm'), '0x' + '2'.repeat(40))).result.status).toBe('error')
  })
  test('Sui: each StakedSui object is a delegation to a pool, with its activation epoch', async () => {
    const A = '0x' + 'b5'.repeat(32)
    const { d } = deps([{ match: (u) => u.hostname === 'graphql.mainnet.sui.io', reply: { data: { address: { objects: { pageInfo: { hasNextPage: false }, nodes: [{ address: '0x' + '05'.repeat(32), contents: { json: { id: '0x05', pool_id: '0x' + 'f5'.repeat(32), stake_activation_epoch: '668', principal: '1000000000' } } }, { address: '0x' + '06'.repeat(32), contents: { json: { pool_id: 'not-a-pool', principal: '5' } } }] } } } } }])
    const r = await createPositionsService({ deps: d }).read(net('sui'), A)
    const data = r.result.status === 'ok' ? r.result.data : null
    expect(data?.positions).toHaveLength(1)
    expect(data?.positions[0]).toMatchObject({ kind: 'delegated', raw: '1000000000', decimals: 9, symbol: 'SUI', counted: true, details: { activationEpoch: 668 } })
    expect(data?.notes).toContain('rewards-not-read')
  })
  test('Cardano: delegation does not move funds, so it is shown but NOT added to the balance; available rewards are not in the balance and are added', async () => {
    const stake = 'stake1u8mt5gqclkq0swmvzx9lvq4jgwsnx9yh030yrxwqwllu0mq2m0l4n'
    const { d } = deps([
      { match: (u) => u.pathname.endsWith('/address_info'), reply: [{ stake_address: stake }] },
      { match: (u) => u.pathname.endsWith('/account_info'), reply: [{ status: 'registered', delegated_pool: 'pool18ean67zwlmnf7jkhtrzr4pfenrnrx6apa2tpxnluc2er20uxlp2', total_balance: '201602222356', rewards_available: '55523265' }] },
    ])
    const r = await createPositionsService({ deps: d }).read(net('cardano'), 'addr1qxl05r7h59tcxqdlrtr0ej8drp0pq4xfa0z53px0pkhs0y8khgsp3lvqlqakcyvt7cptysapxv2fwlz7gxvuqallclkqa6mnxy')
    const p = r.result.status === 'ok' ? r.result.data.positions : []
    expect(p.find((x) => x.kind === 'delegated')).toMatchObject({ counted: false, raw: '201602222356', details: { scope: 'stake-account' } })
    expect(p.find((x) => x.kind === 'rewards')).toMatchObject({ counted: true, raw: '55523265' })
  })
  test('no stake key, or not registered, gives no position; a network without a source says so', async () => {
    const { d } = deps([{ match: (u) => u.pathname.endsWith('/address_info'), reply: [{ stake_address: null }] }])
    const svc = createPositionsService({ deps: d })
    expect((await svc.read(net('cardano'), 'addr1qxl05r7h59tcxqdlrtr0ej8drp0pq4xfa0z53px0pkhs0y8khgsp3lvqlqakcyvt7cptysapxv2fwlz7gxvuqallclkqa6mnxy')).result).toEqual({ status: 'ok', data: { positions: [], notes: [] } })
    expect((await svc.read(net('ethereum'), '0x' + '3'.repeat(40))).result.status).toBe('unsupported')
    expect((await svc.read(net('solana'), 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ')).result.status).toBe('unsupported')
  })
})

describe('the endpoint carries prices and positions with the same strictness', () => {
  const rt = () => createNetworkRuntime({}, createNetworkService(), createNetworkStatsService(), createPriceService({ deps: deps([{ match: () => true, reply: { coins: {} } }]).d }), createPositionsService({ deps: deps([]).d }))
  test('prices: a network and a list of ids, nothing else; no address; at most 40 ids; no repeats', async () => {
    const h = networkEndpoint(rt)
    expect((await get(h, { network: 'ethereum', section: 'prices', ids: 'native' })).status).toBe(200)
    expect((await get(h, { network: 'ethereum', section: 'prices', ids: 'native', address: '0x' + '1'.repeat(40) })).status).toBe(400)
    expect((await get(h, { network: 'ethereum', section: 'prices' })).status).toBe(400)
    expect((await get(h, { network: 'ethereum', section: 'prices', ids: 'native,native' })).status).toBe(400)
    expect((await get(h, { network: 'ethereum', section: 'prices', ids: Array.from({ length: 41 }, (_, i) => `a${i}`).join(',') })).status).toBe(400)
    expect((await get(h, { network: 'ethereum', section: 'prices', ids: 'na tive' })).status).toBe(400)
    expect((await get(h, { network: 'nope', section: 'prices', ids: 'native' })).status).toBe(400)
  })
  test('positions need a valid address of the network\'s own family', async () => {
    const h = networkEndpoint(rt)
    expect((await get(h, { network: 'ethereum', section: 'positions' })).status).toBe(400)
    expect((await get(h, { network: 'ethereum', section: 'positions', address: 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ' })).status).toBe(400)
    expect((await get(h, { network: 'ethereum', section: 'positions', address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' })).status).toBe(200)
    expect((await get(h, { network: 'ethereum', section: 'positions', address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', cursor: 'x' })).status).toBe(400)
  })
})
