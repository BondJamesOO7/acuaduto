import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { createNearReader } from '../../server/networks/near'
import { createPositionsService } from '../../server/portfolio/positions'
import { priceKey } from '../../server/portfolio/prices'
import { familyOfAddress, networkByKey, parseNetworkAddress, type NetworkDef } from '../../src/shared/networks'
import { looksLikeNear, parseNearAccount } from '../../src/shared/near'
import { NO_WAIT, fakeFetch, type Route } from '../networks/fakes'

const NEAR = networkByKey('near') as NetworkDef
const A = 'astrostakers.near'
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
const bodyOf = (b: unknown) => JSON.stringify(b)
const bytes = (v: unknown) => Array.from(Buffer.from(JSON.stringify(v)))
const callResult = (v: unknown) => ({ jsonrpc: '2.0', id: 1, result: { result: bytes(v), logs: [] } })

describe('NEAR accounts', () => {
  test('names and implicit accounts are valid; capitals, bad separators and the wrong length are refused', () => {
    for (const ok of ['near', 'root.near', 'astro-stakers.poolv1.near', 'a_b.c-d.near', '17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1']) expect(parseNearAccount(ok)).toBe(ok)
    for (const bad of ['Root.near', 'a', 'x'.repeat(65), '.near', 'near.', 'a..b', 'a b', '-a.near', 'a.near/../x', 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ']) expect(parseNearAccount(bad)).toBeNull()
    expect(parseNearAccount(5)).toBeNull()
  })
  test('only a name that clearly belongs to NEAR is suggested by shape; the user always chooses the network', () => {
    expect(looksLikeNear('root.near')).toBe(true)
    expect(looksLikeNear('alice')).toBe(false)
    expect(familyOfAddress('root.near')).toBe('near')
    expect(familyOfAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe('evm')
    expect(parseNetworkAddress(NEAR, 'root.near')).toBe('root.near')
    expect(parseNetworkAddress(networkByKey('solana') as NetworkDef, 'root.near')).toBeNull()
  })
})

describe('[fixture] NEAR through RPC, FastNEAR and NearBlocks', () => {
  test('the balance is exact yoctoNEAR; an account that does not exist holds nothing; other errors are failures', async () => {
    const ok = deps([{ match: () => true, reply: { jsonrpc: '2.0', id: 1, result: { amount: '69275457582523329944268221650', locked: '0' } } }])
    expect(await createNearReader(NEAR, ok.deps).balance('near')).toEqual({ raw: '69275457582523329944268221650', decimals: 24, symbol: 'NEAR' })
    const missing = deps([{ match: () => true, reply: { jsonrpc: '2.0', id: 1, error: { name: 'HANDLER_ERROR', cause: { name: 'UNKNOWN_ACCOUNT', info: {} } } } }])
    expect((await createNearReader(NEAR, missing.deps).balance('nobody.near')).raw).toBe('0')
    const other = deps([{ match: () => true, reply: { jsonrpc: '2.0', id: 1, error: { name: 'HANDLER_ERROR', cause: { name: 'INVALID_ACCOUNT' } } } }])
    expect(await code(createNearReader(NEAR, other.deps).balance('near'))).toBe('provider_bad_response')
  })
  test('a throttled RPC hands over to the next one; both throttled is a failure', async () => {
    const first = deps([
      { match: (u) => u.hostname === 'rpc.mainnet.fastnear.com', reply: {}, status: 429 },
      { match: (u) => u.hostname === 'rpc.mainnet.near.org', reply: { jsonrpc: '2.0', id: 1, result: { amount: '5' } } },
    ])
    expect((await createNearReader(NEAR, first.deps).balance('near')).raw).toBe('5')
    expect(first.f.calls.map((c) => c.url.hostname)).toEqual(['rpc.mainnet.fastnear.com', 'rpc.mainnet.near.org'])
    expect(await code(createNearReader(NEAR, deps([{ match: () => true, reply: {}, status: 429 }]).deps).balance('near'))).toBe('provider_rate_limited')
  })
  test('fungible tokens take their decimals and symbols from the contracts; a silent contract stays unknown; paging by fifteen', async () => {
    const tokens = Array.from({ length: 17 }, (_, i) => ({ contract_id: `t${i}.near`, balance: String(1000 + i) }))
    tokens.push({ contract_id: 'zero.near', balance: '0' })
    const { f, deps: d } = deps([
      { match: (u) => u.hostname === 'api.fastnear.com', reply: { account_id: 'near', tokens } },
      { match: (_u, b) => bodyOf(b).includes('ft_metadata'), reply: (_u: URL, b: unknown) => (bodyOf(b).includes('t3.near') ? { jsonrpc: '2.0', id: 1, error: { name: 'HANDLER_ERROR' } } : callResult({ symbol: 'TKN', name: 'Token', decimals: 6 })) },
    ])
    const r = createNearReader(NEAR, d)
    const page = await r.tokens?.('near', null)
    expect(page?.items).toHaveLength(15)
    expect(page?.items[0]).toMatchObject({ id: 't0.near', symbol: 'TKN', decimals: 6, raw: '1000' })
    expect(page?.items[3]).toMatchObject({ id: 't3.near', decimals: null, symbol: null })
    expect(page?.nextCursor).toBeTruthy()
    const page2 = await r.tokens?.('near', page?.nextCursor ?? null)
    expect(page2?.items.map((i) => i.id)).toEqual(['t15.near', 't16.near'])
    expect(page2?.nextCursor).toBeNull()
    expect(f.calls.every((c) => ['api.fastnear.com', 'rpc.mainnet.fastnear.com'].includes(c.url.hostname))).toBe(true)
  })
  test('transactions: exact deposit, the network result, newest first from NearBlocks, and a page cursor', async () => {
    const H = '8Q5Pdm9kKJrHtj6b6UtkWAKRStX7PEGfGtb2JAfdZPUm'
    const tx = (hash: string | null, status: boolean | null, deposit: string | null) => ({ transaction_hash: hash, block_timestamp: '1798040315964749978', signer_account_id: 'a.near', receiver_account_id: 'near', actions: [{ action: 'TRANSFER', method: null, deposit }], outcomes: { status }, block: { block_height: 230348863 } })
    const { f, deps: d } = deps([{ match: (u) => u.hostname === 'api.nearblocks.io', reply: { txns: [tx(H, true, '1000000000000000000000000'), tx(H.replace('8', '9'), false, null), tx(null, true, '1'), ...Array.from({ length: 22 }, () => tx(H.replace('8', 'A'), null, null))] } }])
    const r = createNearReader(NEAR, d)
    const page = await r.activity?.('near', null)
    expect(page?.items.slice(0, 2).map((i) => i.status)).toEqual(['success', 'failed'])
    expect(page?.items[0]).toMatchObject({ family: 'near', from: 'a.near', to: 'near', value: { raw: '1000000000000000000000000', decimals: 24, symbol: 'NEAR' }, method: 'TRANSFER' })
    expect(page?.items[0]?.timestamp).toBe(new Date(1798040315964).toISOString())
    expect(page?.items[0]?.explorerUrl).toBe(`https://nearblocks.io/txns/${H}`)
    expect(page?.nextCursor).toBeTruthy()
    await r.activity?.('near', page?.nextCursor ?? null)
    expect(f.calls[1]?.url.searchParams.get('page')).toBe('2')
    expect(await code(r.activity?.('near', Buffer.from('{"page":-1}').toString('base64url')) as Promise<unknown>)).toBe('invalid_parameter')
  })
  test('a value that is not a NEAR account never reaches a URL', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: {} }])
    expect(await code(createNearReader(NEAR, d).balance('../x'))).toBe('invalid_address')
    expect(f.calls.length).toBe(0)
  })
})

describe('[fixture] NEAR staking and prices', () => {
  test('each pool contract says what is staked and what is waiting; rewards are inside the staked balance', async () => {
    const { deps: d } = deps([
      { match: (u) => u.hostname === 'api.fastnear.com', reply: { pools: [{ pool_id: 'astro-stakers.poolv1.near' }, { pool_id: 'Bad Pool' }, { pool_id: 'other.poolv1.near' }] } },
      { match: (_u, b) => bodyOf(b).includes('get_account'), reply: (_u: URL, _b: unknown) => callResult({ account_id: A, staked_balance: '358387417428893176199769074', unstaked_balance: '1000000000000000000000000', can_withdraw: false }) },
    ])
    const r = await createPositionsService({ deps: d, ttlMs: 0 }).read(NEAR, A)
    expect(r.result.status).toBe('ok')
    if (r.result.status !== 'ok') return
    const p = r.result.data.positions
    expect(p.filter((x) => x.details.pool === 'astro-stakers.poolv1.near').map((x) => [x.kind, x.raw])).toEqual([['delegated', '358387417428893176199769074'], ['pending-withdrawal', '1000000000000000000000000']])
    expect(p.every((x) => x.counted && x.decimals === 24)).toBe(true)
    expect(p.some((x) => x.details.pool === 'Bad Pool')).toBe(false)
    expect(r.result.data.notes).toContain('rewards-not-read')
  })
  test('a failing source is an error, never an empty staking list', async () => {
    const bad = await createPositionsService({ deps: deps([{ match: () => true, reply: {}, status: 503 }]).deps, ttlMs: 0 }).read(NEAR, A)
    expect(bad.result.status).toBe('error')
  })
  test('NEAR is priced by CoinGecko id and fungible tokens by contract', () => {
    expect(priceKey(NEAR, 'native')).toBe('coingecko:near')
    expect(priceKey(NEAR, 'usdt.tether-token.near')).toBe('near:usdt.tether-token.near')
    expect(priceKey(NEAR, 'Bad Contract!')).toBeNull()
  })
})
