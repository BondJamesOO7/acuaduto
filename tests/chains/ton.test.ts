import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { createTonReader } from '../../server/networks/ton'
import { createPositionsService } from '../../server/portfolio/positions'
import { createPriceService } from '../../server/portfolio/prices'
import { familyOfAddress, networkByKey, parseNetworkAddress, explorerLink, type NetworkDef } from '../../src/shared/networks'
import { crc16, friendlyTon, parseTonAccount, parseTonAddress, rawTon } from '../../src/shared/ton'
import { NO_WAIT, fakeFetch, type Route } from '../networks/fakes'

const TON = networkByKey('ton') as NetworkDef
const A = 'UQAmdkI6NheiTIhGZX1c7sLJt9o2dXKxkpCMNsBaprmcIvTy' // the public test wallet
const RAW = '0:2676423a3617a24c8846657d5ceec2c9b7da367572b192908c36c05aa6b99c22'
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
const at = (path: string) => (u: URL) => u.pathname === path

describe('TON addresses: one account, one identity', () => {
  test('friendly, bounceable and raw spellings of one account are the same entry', () => {
    const acc = parseTonAccount(A)
    expect(acc).toEqual({ workchain: 0, hash: RAW.slice(2) })
    expect(rawTon(acc as NonNullable<typeof acc>)).toBe(RAW)
    expect(parseTonAddress(RAW)).toBe(A)
    // The bounceable form (EQ...) is the same account with another flag byte and its own checksum.
    const body = Buffer.concat([Buffer.from([0x11, 0x00]), Buffer.from(RAW.slice(2), 'hex')])
    const c = crc16(body)
    const eq = Buffer.concat([body, Buffer.from([c >> 8, c & 255])]).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')
    expect(eq.startsWith('EQ')).toBe(true)
    expect(parseTonAddress(eq)).toBe(A)
    expect(friendlyTon({ workchain: 0, hash: RAW.slice(2) })).toBe(A)
  })
  test('a wrong checksum, a test-network flag, the wrong length and addresses of other families are refused', () => {
    expect(parseTonAddress(A.slice(0, 47) + (A.endsWith('y') ? 'z' : 'y'))).toBeNull()
    const body = Buffer.concat([Buffer.from([0x91, 0x00]), Buffer.from(RAW.slice(2), 'hex')]) // 0x11 + test flag 0x80
    const c = crc16(body)
    expect(parseTonAddress(Buffer.concat([body, Buffer.from([c >> 8, c & 255])]).toString('base64url'))).toBeNull()
    expect(parseTonAddress(A.slice(0, 40))).toBeNull()
    expect(parseTonAddress('0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBeNull()
    expect(parseTonAddress('GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ')).toBeNull()
    expect(parseTonAddress('2:' + 'a'.repeat(64))).toBeNull()
    expect(parseTonAddress(5)).toBeNull()
  })
  test('the network parser and the family hint use the TON rules, and never the EVM rules', () => {
    expect(parseNetworkAddress(TON, A)).toBe(A)
    expect(parseNetworkAddress(TON, '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBeNull()
    expect(parseNetworkAddress(networkByKey('ethereum') as NetworkDef, A)).toBeNull()
    expect(familyOfAddress(A)).toBe('ton')
    expect(familyOfAddress(RAW)).toBe('ton')
    expect(explorerLink(TON, 'address', A)).toBe(`https://tonviewer.com/${A}`)
  })
})

describe('[fixture] TON through TonAPI', () => {
  test('balance is exact; a number too big for JSON is read again, as a string, from TON Center', async () => {
    const small = deps([{ match: at(`/v2/accounts/${A}`), reply: { balance: 9984602470, status: 'active' } }])
    expect(await createTonReader(TON, small.deps).balance(A)).toEqual({ raw: '9984602470', decimals: 9, symbol: 'TON' })
    const big = deps([
      { match: at(`/v2/accounts/${A}`), reply: { balance: 1.2345678901234567e19 } },
      { match: (u) => u.hostname === 'toncenter.com', reply: { balance: '12345678901234567890' } },
    ])
    expect(await createTonReader(TON, big.deps).balance(A)).toEqual({ raw: '12345678901234567890', decimals: 9, symbol: 'TON' })
    expect(await code(createTonReader(TON, deps([{ match: () => true, reply: { balance: -1 } }]).deps).balance(A))).toBe('provider_bad_response')
    expect(await code(createTonReader(TON, deps([{ match: () => true, reply: { nothing: true } }]).deps).balance(A))).toBe('provider_bad_response')
  })
  test('a never used account is a real zero, a failing source is an error and never zero', async () => {
    expect((await createTonReader(TON, deps([{ match: () => true, reply: { balance: 0, status: 'nonexist' } }]).deps).balance(A)).raw).toBe('0')
    expect(await code(createTonReader(TON, deps([{ match: () => true, reply: {}, status: 429 }]).deps).balance(A))).toBe('provider_rate_limited')
    expect(await code(createTonReader(TON, deps([{ match: () => true, reply: {}, status: 500 }]).deps).balance(A))).toBe('provider_unavailable')
  })
  test('jettons keep their own decimals, symbol and name; scam-flagged and malformed ones are left out', async () => {
    const j = (address: string, balance: string, decimals: number, symbol: string, verification: string) => ({ balance, jetton: { address, name: `${symbol} coin`, symbol, decimals, verification } })
    const { deps: d } = deps([{ match: at(`/v2/accounts/${A}/jettons`), reply: { balances: [
      j('0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe', '1500000', 6, 'USD₮', 'whitelist'),
      j('0:' + '11'.repeat(32), '123456789012345678901234567890', 9, 'BIG', 'none'),
      j('0:' + '22'.repeat(32), '5', 9, 'SCAM', 'blacklist'),
      j('0:' + '33'.repeat(32), '0', 9, 'ZERO', 'whitelist'),
      j('not-an-address', '7', 9, 'BAD', 'none'),
      { balance: '9', jetton: { address: '0:' + '44'.repeat(32), symbol: 'NODEC', decimals: 'x' } },
    ] } }])
    const page = await createTonReader(TON, d).tokens?.(A, null)
    expect(page?.items.map((i) => i.symbol)).toEqual(['USD₮', 'BIG', 'NODEC'])
    expect(page?.items[0]).toMatchObject({ raw: '1500000', decimals: 6, name: 'USD₮ coin' })
    expect(page?.items[1]?.raw).toBe('123456789012345678901234567890') // beyond 2^53: every digit kept
    expect(page?.items[2]?.decimals).toBeNull() // unknown decimals stay unknown, they are never assumed
  })
  test('events: newest first, scam events left out, a failed action is a failed event, a cursor continues, only TonAPI is called', async () => {
    const ev = (id: string, extra: Record<string, unknown> = {}, actions: unknown[] = [{ type: 'TonTransfer', status: 'ok', TonTransfer: { sender: { address: '0:' + '55'.repeat(32) }, recipient: { address: RAW }, amount: 99309065 } }]) => ({ event_id: id, timestamp: 1797861035, is_scam: false, in_progress: false, actions, ...extra })
    const { f, deps: d } = deps([{ match: at(`/v2/accounts/${A}/events`), reply: { events: [ev('a'.repeat(64)), ev('b'.repeat(64), { is_scam: true }), ev('c'.repeat(64), {}, [{ type: 'JettonTransfer', status: 'failed', JettonTransfer: {} }]), ev('junk')], next_from: 48008673000001 } }])
    const r = createTonReader(TON, d)
    const page = await r.activity?.(A, null)
    expect(page?.items.map((i) => [i.id[0], i.status, i.method])).toEqual([['a', 'success', 'TonTransfer'], ['c', 'failed', 'JettonTransfer']])
    expect(page?.items[0]).toMatchObject({ family: 'ton', value: { raw: '99309065', decimals: 9, symbol: 'TON' }, to: A })
    expect(page?.items[0]?.explorerUrl).toBe(`https://tonviewer.com/transaction/${'a'.repeat(64)}`)
    expect(page?.nextCursor).toBeTruthy()
    await r.activity?.(A, page?.nextCursor ?? null)
    expect(f.calls[1]?.url.searchParams.get('before_lt')).toBe('48008673000001')
    expect(f.calls.every((c) => c.url.hostname === 'tonapi.io')).toBe(true)
    expect(await code(r.activity?.(A, Buffer.from('{"before":"x\\" evil"}').toString('base64url')) as Promise<unknown>)).toBe('invalid_parameter')
  })
  test('a value that is not a TON address never reaches a URL', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: {} }])
    expect(await code(createTonReader(TON, d).balance('../../etc/passwd'))).toBe('invalid_address')
    expect(await code(createTonReader(TON, d).tokens?.('0x1234', null) as Promise<unknown>)).toBe('invalid_address')
    expect(f.calls.length).toBe(0)
  })
})

describe('[fixture] TON prices and staking', () => {
  const USDT = '0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe'
  test('the coin is priced by DefiLlama and the jettons by TonAPI; a jetton without a rate stays unpriced, not zero', async () => {
    const { f, deps: d } = deps([
      { match: (u) => u.hostname === 'coins.llama.fi', reply: { coins: { 'coingecko:the-open-network': { price: 0.72, symbol: 'TON', confidence: 0.99, timestamp: 1797861035 } } } },
      { match: (u) => u.hostname === 'tonapi.io', reply: { rates: { [USDT]: { prices: { USD: 0.9989 } }, ['0:' + '11'.repeat(32)]: { prices: { USD: 0 } } } } },
    ])
    const r = await createPriceService({ deps: d }).read(TON, ['native', USDT, '0:' + '11'.repeat(32), 'junk'])
    expect(r.quotes.native?.usd).toBe(0.72)
    expect(r.quotes[USDT]).toMatchObject({ usd: 0.9989, source: 'tonapi' })
    expect(r.missing.sort()).toEqual(['0:' + '11'.repeat(32), 'junk'].sort())
    expect(r.quotes['0:' + '11'.repeat(32)]).toBeUndefined()
    expect(f.calls.map((c) => c.url.hostname).sort()).toEqual(['coins.llama.fi', 'tonapi.io'])
  })
  test('when TonAPI fails the native price survives and the jettons are unpriced', async () => {
    const { deps: d } = deps([
      { match: (u) => u.hostname === 'coins.llama.fi', reply: { coins: { 'coingecko:the-open-network': { price: 0.72, confidence: 0.99 } } } },
      { match: (u) => u.hostname === 'tonapi.io', reply: {}, status: 500 },
    ])
    const r = await createPriceService({ deps: d }).read(TON, ['native', USDT])
    expect(r.quotes.native?.usd).toBe(0.72)
    expect(r.missing).toEqual([USDT])
  })
  test('nominator pool positions are read exactly; zero amounts are not positions; a failure is an error, not an empty list', async () => {
    const pool = 'EQCjk1hh952vWaE9bRguFkAhDAL5jj3xj9p0uPWrFBq_GEMS'
    const { deps: d } = deps([{ match: (u) => u.pathname.startsWith('/v2/staking/nominator/'), reply: { pools: [{ pool: parseTonAddress(pool) ?? '', amount: 5_000_000_000, pending_deposit: 0, pending_withdraw: 1_000_000_000, ready_withdraw: 0 }, { pool: 'bad', amount: 7 }] } }])
    const ok = await createPositionsService({ deps: d, ttlMs: 0 }).read(TON, A)
    expect(ok.result.status === 'ok' ? ok.result.data.positions.map((p) => [p.kind, p.raw, p.counted]) : null).toEqual([['delegated', '5000000000', true], ['pending-withdrawal', '1000000000', true]])
    const failing = deps([{ match: () => true, reply: {}, status: 503 }])
    const bad = await createPositionsService({ deps: failing.deps, ttlMs: 0 }).read(TON, A)
    expect(bad.result.status).toBe('error')
  })
})
