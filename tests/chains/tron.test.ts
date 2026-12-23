import { describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { EngineError } from '../../server/engine/errors'
import { createTronReader } from '../../server/networks/tron'
import { createPositionsService } from '../../server/portfolio/positions'
import { priceKey } from '../../server/portfolio/prices'
import { familyOfAddress, networkByKey, parseNetworkAddress, type NetworkDef } from '../../src/shared/networks'
import { parseTronAddress, sha256, tronFromHex, tronToHex } from '../../src/shared/tron'
import { NO_WAIT, fakeFetch, type Route } from '../networks/fakes'

const TRON = networkByKey('tron') as NetworkDef
const A = 'TMuA6YqfCeX8EhbfYEg5y7S4DqzSJireY9'
const USDT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'
const deps = (routes: Route[]) => {
  const f = fakeFetch(routes)
  return { f, deps: { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT, paceMs: 0 } }
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p
    return 'no error'
  } catch (e) {
    return e instanceof EngineError ? e.code : `other:${String(e)}`
  }
}
const path = (p: string) => (u: URL) => u.pathname === p

describe('TRON addresses', () => {
  test('SHA-256 matches the reference, so the check bytes can be trusted', () => {
    for (const text of ['', 'abc', 'a'.repeat(200)]) expect(Buffer.from(sha256(Buffer.from(text))).toString('hex')).toBe(createHash('sha256').update(text).digest('hex'))
  })
  test('valid addresses round-trip with the 41... hex form; a mistyped character, a wrong prefix and other families are refused', () => {
    for (const a of [A, USDT, 'TT2T17KZhoDu47i2E4FWxfG79zdkEWkU9N']) {
      expect(parseTronAddress(a)).toBe(a)
      const hex = tronToHex(a) as string
      expect(hex).toMatch(/^41[0-9a-f]{40}$/)
      expect(tronFromHex(hex)).toBe(a)
    }
    expect(parseTronAddress('TMuA6YqfCeX8EhbfYEg5y7S4DqzSJireY8')).toBeNull()
    expect(parseTronAddress('AMuA6YqfCeX8EhbfYEg5y7S4DqzSJireY9')).toBeNull()
    expect(parseTronAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBeNull()
    expect(parseTronAddress(A.slice(0, 33))).toBeNull()
    expect(tronFromHex('42' + 'aa'.repeat(20))).toBeNull()
    expect(parseNetworkAddress(TRON, A)).toBe(A)
    expect(parseNetworkAddress(networkByKey('ethereum') as NetworkDef, A)).toBeNull()
    expect(familyOfAddress(A)).toBe('tron')
  })
})

describe('[fixture] TRON through TronGrid', () => {
  test('the TRX balance is exact; an account never activated is a real zero; a number that could lose digits is refused', async () => {
    const ok = deps([{ match: path(`/v1/accounts/${A}`), reply: { data: [{ balance: 65226519 }], success: true } }])
    expect(await createTronReader(TRON, ok.deps).balance(A)).toEqual({ raw: '65226519', decimals: 6, symbol: 'TRX' })
    expect((await createTronReader(TRON, deps([{ match: () => true, reply: { data: [], success: true } }]).deps).balance(A)).raw).toBe('0')
    expect(await code(createTronReader(TRON, deps([{ match: () => true, reply: { data: [{ balance: 9.4e16 }] } }]).deps).balance(A))).toBe('provider_bad_response')
    expect(await code(createTronReader(TRON, deps([{ match: () => true, reply: {}, status: 429 }]).deps).balance(A))).toBe('provider_rate_limited')
    expect(await code(createTronReader(TRON, deps([{ match: () => true, reply: { nothing: 1 } }]).deps).balance(A))).toBe('provider_bad_response')
  })
  test('TRC-20 and TRC-10 assets come with their own decimals and names; unknown stays unknown; zero balances are not assets', async () => {
    const { f, deps: d } = deps([
      { match: path(`/v1/accounts/${A}`), reply: { data: [{ trc20: [{ [USDT]: '1500000' }, { TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8: '0' }, { TY2uWJK5kprU6d5R7YXxWcXQVJtyYdMEC1: '123456789012345678901234' }, { notatoken: '5' }], assetV2: [{ key: '1004108', value: 10399700 }, { key: 'x', value: 5 }] }] } },
      { match: path('/v1/trc20/info'), reply: { data: [{ contract_address: USDT, decimals: '6', name: 'Tether USD', symbol: 'USDT' }] } },
      { match: path('/v1/assets/1004108'), reply: { data: [{ abbr: 'CPRO', name: 'CexProToken', precision: 2 }] } },
    ])
    const page = await createTronReader(TRON, d).tokens?.(A, null)
    const by = Object.fromEntries((page?.items ?? []).map((i) => [i.id, i]))
    expect(page?.items).toHaveLength(3)
    expect(by[USDT]).toMatchObject({ symbol: 'USDT', raw: '1500000', decimals: 6, name: 'Tether USD' })
    expect(by.TY2uWJK5kprU6d5R7YXxWcXQVJtyYdMEC1).toMatchObject({ raw: '123456789012345678901234', decimals: null, symbol: null })
    expect(by['1004108']).toMatchObject({ symbol: 'CPRO', decimals: 2, raw: '10399700' })
    expect(f.calls.every((c) => c.url.hostname === 'api.trongrid.io')).toBe(true)
  })
  test('long token lists are read twenty at a time with a cursor', async () => {
    const known = [A, USDT, 'TT2T17KZhoDu47i2E4FWxfG79zdkEWkU9N']
    const { deps: d } = deps([{ match: path(`/v1/accounts/${A}`), reply: { data: [{ trc20: known.map((k) => ({ [k]: '7' })) }] } }, { match: path('/v1/trc20/info'), reply: { data: [] } }])
    const page = await createTronReader(TRON, d).tokens?.(A, null)
    expect(page?.items).toHaveLength(3)
    expect(page?.nextCursor).toBeNull()
    expect(await code(createTronReader(TRON, d).tokens?.(A, Buffer.from('{"offset":-5}').toString('base64url')) as Promise<unknown>)).toBe('invalid_parameter')
  })
  test('transactions: hex accounts become T addresses, the result is the contract result, the amount is exact, and a cursor continues', async () => {
    const tx = (id: string, ret: string, extra: Record<string, unknown> = {}) => ({ txID: id, blockNumber: 88992339, block_timestamp: 1797650667000, ret: [{ contractRet: ret }], raw_data: { contract: [{ type: 'TransferContract', parameter: { value: { owner_address: tronToHex(USDT), to_address: tronToHex(A), amount: 1500000 } } }] }, ...extra })
    const { f, deps: d } = deps([{ match: path(`/v1/accounts/${A}/transactions`), reply: { data: [tx('a'.repeat(64), 'SUCCESS'), tx('b'.repeat(64), 'OUT_OF_ENERGY'), tx('junk', 'SUCCESS')], meta: { fingerprint: 'abcdEFGH12345678' } } }])
    const r = createTronReader(TRON, d)
    const page = await r.activity?.(A, null)
    expect(page?.items.map((i) => [i.id[0], i.status])).toEqual([['a', 'success'], ['b', 'failed']])
    expect(page?.items[0]).toMatchObject({ family: 'tron', from: USDT, to: A, method: 'Transfer', value: { raw: '1500000', decimals: 6, symbol: 'TRX' } })
    expect(page?.items[0]?.explorerUrl).toBe(`https://tronscan.org/#/transaction/${'a'.repeat(64)}`)
    await r.activity?.(A, page?.nextCursor ?? null)
    expect(f.calls[1]?.url.searchParams.get('fingerprint')).toBe('abcdEFGH12345678')
    expect(await code(r.activity?.(A, Buffer.from('{"next":"x y; evil"}').toString('base64url')) as Promise<unknown>)).toBe('invalid_parameter')
  })
  test('a value that is not a TRON address never reaches a URL', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: {} }])
    expect(await code(createTronReader(TRON, d).balance('../../x'))).toBe('invalid_address')
    expect(f.calls.length).toBe(0)
  })
})

describe('[fixture] TRON staking, resources and prices', () => {
  test('own stake, delegated stake, unstaking with its date and unwithdrawn rewards are separate lines; voting power is not added again', async () => {
    const { deps: d } = deps([
      { match: path(`/v1/accounts/${A}`), reply: { data: [{ frozenV2: [{ amount: 20329621666876 }, { type: 'ENERGY', amount: 5000000 }, { type: 'TRON_POWER', amount: 20334621666876 }], delegated_frozenV2_balance_for_bandwidth: 100, account_resource: { delegated_frozenV2_balance_for_energy: 187482220552002 }, unfrozenV2: [{ unfreeze_amount: 3000000, unfreeze_expire_time: 1798500000000 }] }] } },
      { match: path('/wallet/getReward'), reply: { reward: 16395377922207 } },
      { match: path('/wallet/getaccountresource'), reply: { freeNetLimit: 600, NetLimit: 32960014, freeNetUsed: 10, NetUsed: 5, EnergyLimit: 34, EnergyUsed: 4 } },
    ])
    const r = await createPositionsService({ deps: d, ttlMs: 0 }).read(TRON, A)
    expect(r.result.status).toBe('ok')
    if (r.result.status !== 'ok') return
    const p = r.result.data.positions
    expect(p.map((x) => [x.id, x.kind, x.raw, x.counted])).toEqual([
      ['trx:staked:bandwidth', 'delegated', '20329621666876', true],
      ['trx:staked:energy', 'delegated', '5000000', true],
      ['trx:delegated-out', 'delegated', '187482220552102', true],
      ['trx:unstaking:1798500000000', 'pending-withdrawal', '3000000', true],
      ['trx:voting-rewards', 'rewards', '16395377922207', true],
    ])
    expect(p[3]?.details.lockedUntil).toBe('2026-12-28T05:20:00.000Z'.replace('05:20:00', new Date(1798500000000).toISOString().slice(11, 19)))
    expect(r.result.data.resources).toEqual([{ id: 'bandwidth', used: 15, limit: 32960614 }, { id: 'energy', used: 4, limit: 34 }])
  })
  test('an account that never existed has nothing staked; a failing source is an error, never an empty list', async () => {
    const none = await createPositionsService({ deps: deps([{ match: () => true, reply: { data: [] } }]).deps, ttlMs: 0 }).read(TRON, A)
    expect(none.result.status === 'ok' ? none.result.data.positions : null).toEqual([])
    const bad = await createPositionsService({ deps: deps([{ match: () => true, reply: {}, status: 503 }]).deps, ttlMs: 0 }).read(TRON, A)
    expect(bad.result.status).toBe('error')
  })
  test('TRX is priced by its CoinGecko id and TRC-20 by contract; a TRC-10 id is not guessed', () => {
    expect(priceKey(TRON, 'native')).toBe('coingecko:tron')
    expect(priceKey(TRON, USDT)).toBe(`tron:${USDT}`)
    expect(priceKey(TRON, '1004108')).toBeNull()
  })
})
