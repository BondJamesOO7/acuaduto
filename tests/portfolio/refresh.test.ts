import { describe, expect, test } from 'bun:test'
import { consolidate } from '../../src/features/portfolio/engine'
import type { PriceBook, SavedWallet, WalletNetworkInput } from '../../src/features/portfolio/model'
import { applyResult, emptyPair, inputsFor, parseReads, pairKey, prune, timesOf, type ReadsMap } from '../../src/features/portfolio/reads'
import { Refresher, priceBook, refreshPrices, resetPrices } from '../../src/features/portfolio/refresh'
import { diffSnapshots, snapshotOf } from '../../src/features/portfolio/snapshots'
import { walletsKey } from '../../src/features/portfolio/store'

// FIXTURES: reads that succeed, fail or throw, to prove that a failed refresh never empties a balance and never floods a source.
const W = (id: string, over: Partial<SavedWallet> = {}): SavedWallet => ({ id, label: id, origin: 'manual', included: true, family: 'evm', address: `0x${id.padEnd(40, '0')}`, networks: ['ethereum'], addedAt: '2026-12-20T00:00:00Z', ...over })
const w1 = W('a1')
const ok = <T,>(data: T) => ({ status: 'ok' as const, data })
const eth = (raw: string) => ok({ raw, decimals: 18, symbol: 'ETH' })
const result = (walletId: string, networkKey: string, over: Partial<WalletNetworkInput> = {}): WalletNetworkInput => ({ walletId, networkKey, balance: eth('1000000000000000000'), tokens: ok({ items: [], more: false }), positions: { status: 'unsupported', reason: 'x' }, ...over })
const T1 = '2026-12-20T10:00:00.000Z'
const T2 = '2026-12-20T11:00:00.000Z'
const book: PriceBook = { ethereum: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null } } } }

describe('a failed refresh keeps the last good reading and never makes a balance zero', () => {
  test('the first good reading is stored with its time; a later failure keeps it, with the failure and its code', () => {
    let m: ReadsMap = applyResult({}, result('a1', 'ethereum'), T1)
    m = applyResult(m, result('a1', 'ethereum', { balance: { status: 'error', code: 'provider_timeout' }, tokens: { status: 'error', code: 'provider_rate_limited' } }), T2)
    const p = m[pairKey('a1', 'ethereum')]
    expect(p?.balance).toMatchObject({ data: { raw: '1000000000000000000' }, at: T1, attempt: { ok: false, code: 'provider_timeout' } })
    const inputs = inputsFor([w1], m)
    expect(inputs[0]?.balance).toEqual({ status: 'ok', data: { raw: '1000000000000000000', decimals: 18, symbol: 'ETH' }, stale: { at: T1, code: 'provider_timeout' } })
  })
  test('the portfolio keeps counting the stale balance, and says its coverage is not complete', () => {
    let m = applyResult({}, result('a1', 'ethereum'), T1)
    m = applyResult(m, result('a1', 'ethereum', { balance: { status: 'error', code: 'provider_timeout' } }), T2)
    const p = consolidate([w1], inputsFor([w1], m), book, new Date(T2), timesOf([w1], m))
    expect(p.totalUsd).toBeCloseTo(2000, 6)
    expect(p.coverage.entries[0]?.balance).toBe('stale')
    expect(p.coverage).toMatchObject({ complete: false, failed: 1 })
    expect(p.generatedAt).toBe(T2) // the newest successful reading (the tokens); the balance is older
    expect(p.oldestAt).toBe(T1)
  })
  test('a failure with nothing read before is an error, not an empty balance', () => {
    const m = applyResult({}, result('a1', 'ethereum', { balance: { status: 'error', code: 'provider_timeout' } }), T1)
    const p = consolidate([w1], inputsFor([w1], m), book, new Date(T1))
    expect(p.holdings.find((h) => h.assetId === 'native')).toBeUndefined()
    expect(p.coverage.entries[0]?.balance).toBe('error')
  })
  test('a good reading replaces the old one; a section the network does not have stays unsupported', () => {
    let m = applyResult({}, result('a1', 'ethereum'), T1)
    m = applyResult(m, result('a1', 'ethereum', { balance: eth('3000000000000000000') }), T2)
    expect(m[pairKey('a1', 'ethereum')]?.balance).toMatchObject({ data: { raw: '3000000000000000000' }, at: T2, attempt: { ok: true } })
    expect(inputsFor([w1], m)[0]?.positions.status).toBe('unsupported')
  })
  test('a stale reading cannot confirm a movement either way', () => {
    const base = consolidate([w1], [result('a1', 'ethereum')], book, new Date(T1))
    const staleInput = { ...result('a1', 'ethereum'), balance: { status: 'ok' as const, data: { raw: '1000000000000000000', decimals: 18, symbol: 'ETH' }, stale: { at: T1, code: 'provider_timeout' } } }
    const stale = consolidate([w1], [staleInput], book, new Date(T2))
    const r = diffSnapshots(snapshotOf(base, walletsKey([w1])), snapshotOf(stale, walletsKey([w1])))
    expect(r.changes).toEqual([])
    expect(stale.coverage.complete).toBe(false)
  })
  test('addresses left out are not in the portfolio, and what is no longer followed is dropped from the store', () => {
    const w2 = W('b2', { included: false })
    let m = applyResult({}, result('a1', 'ethereum'), T1)
    m = applyResult(m, result('b2', 'ethereum'), T1)
    expect(inputsFor([w1, w2], m).map((i) => i.walletId)).toEqual(['a1'])
    expect(Object.keys(prune(m, [w1]))).toEqual([pairKey('a1', 'ethereum')])
    expect(walletsKey([w1, w2])).toBe(walletsKey([w1])) // history is of what is included
  })
  test('what is stored is checked again on load, and anything odd is dropped, never repaired', () => {
    const good = applyResult({}, result('a1', 'ethereum'), T1)
    expect(Object.keys(parseReads(JSON.stringify(good)))).toEqual([pairKey('a1', 'ethereum')])
    const bad = { ...good, 'a1|nowhere': emptyPair(), 'b2|ethereum': { balance: { supported: true, data: { raw: '-5', decimals: 18 }, at: T1, attempt: null }, tokens: emptyPair().tokens, positions: emptyPair().positions } }
    expect(Object.keys(parseReads(JSON.stringify(bad)))).toEqual([pairKey('a1', 'ethereum')])
    expect(parseReads('{nope')).toEqual({})
    expect(parseReads(null)).toEqual({})
  })
})

describe('refreshing is paced: no flood, no repeats, a failed line can be retried', () => {
  const make = (read: (w: SavedWallet, k: string) => Promise<WalletNetworkInput>, opts: { now?: () => number; width?: number } = {}) => {
    let store: ReadsMap = {}
    const r = new Refresher({ read, get: () => store, set: (m) => { store = m }, freshMs: 20_000, retryMs: 5_000, ...opts })
    return { r, store: () => store }
  }
  test('never more than the width at once, however many addresses are refreshed', async () => {
    let running = 0
    let peak = 0
    const wallets = Array.from({ length: 10 }, (_, i) => W(`w${i}`))
    const { r } = make(async (w, k) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((res) => setTimeout(res, 5))
      running--
      return result(w.id, k)
    })
    const n = await r.run(wallets, wallets.map((w) => ({ walletId: w.id, networkKey: 'ethereum' })))
    expect(n).toBe(10)
    expect(peak).toBeLessThanOrEqual(4)
  })
  test('the same pair is not read twice at once, nor again right after a good reading', async () => {
    let calls = 0
    let t = 1_000_000
    const { r } = make(async (w, k) => { calls++; await new Promise((res) => setTimeout(res, 10)); return result(w.id, k) }, { now: () => t })
    const pair = [{ walletId: 'a1', networkKey: 'ethereum' }]
    await Promise.all([r.run([w1], pair), r.run([w1], pair), r.run([w1], pair)])
    expect(calls).toBe(1)
    await r.run([w1], pair)
    expect(calls).toBe(1) // read a moment ago
    t += 21_000
    await r.run([w1], pair)
    expect(calls).toBe(2)
  })
  test('a failed pair can be tried again after a short pause, not at once', async () => {
    let calls = 0
    let t = 1_000_000
    const { r, store } = make((w, k) => { calls++; return Promise.resolve(calls === 1 ? result(w.id, k, { balance: { status: 'error', code: 'provider_rate_limited' } }) : result(w.id, k)) }, { now: () => t })
    const pair = [{ walletId: 'a1', networkKey: 'ethereum' }]
    await r.run([w1], pair)
    expect(store()[pairKey('a1', 'ethereum')]?.balance.attempt?.ok).toBe(false)
    expect(await r.run([w1], pair)).toBe(0)
    t += 6_000
    expect(await r.run([w1], pair)).toBe(1)
    expect(store()[pairKey('a1', 'ethereum')]?.balance.attempt?.ok).toBe(true)
  })
  test('a read that throws is a failed read and does not stop the others or erase the last good one', async () => {
    let t = 1_000_000
    const w2 = W('b2')
    const seed = applyResult({}, result('a1', 'ethereum'), T1)
    let store: ReadsMap = seed
    const r = new Refresher({ read: (w, k) => (w.id === 'a1' ? Promise.reject(new Error('boom')) : Promise.resolve(result(w.id, k))), get: () => store, set: (m) => { store = m }, now: () => t })
    await r.run([w1, w2], [{ walletId: 'a1', networkKey: 'ethereum' }, { walletId: 'b2', networkKey: 'ethereum' }])
    expect(store[pairKey('b2', 'ethereum')]?.balance.data?.raw).toBe('1000000000000000000')
    expect(store[pairKey('a1', 'ethereum')]?.balance.data?.raw).toBe('1000000000000000000') // untouched
    t += 1
  })
})

describe('prices: a refresh for one address never unprices another, and a failure keeps the earlier quotes for a while', () => {
  test('quotes are merged; a failing source keeps what there was; they are not used after an hour', async () => {
    resetPrices()
    const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
    const m = applyResult({}, result('a1', 'ethereum', { tokens: ok({ items: [{ id: USDC, symbol: 'USDC', name: null, raw: '1', decimals: 6, explorerUrl: null }], more: false }) }), T1)
    const quote = (usd: number) => ({ usd, symbol: null, confidence: 0.99, at: null })
    await refreshPrices([w1], m, (_n, ids) => Promise.resolve({ network: { key: 'ethereum', scope: 'x' }, scopeKind: 'prices', generatedAt: T1, source: 'defillama-coins', quotes: Object.fromEntries(ids.map((i) => [i, quote(i === 'native' ? 2000 : 1)])), missing: [], reason: null }))
    expect(priceBook().ethereum?.quotes.native?.usd).toBe(2000)
    // another address holds another token: only that one is asked, and the earlier ones stay
    const m2 = applyResult({}, result('b2', 'ethereum', { tokens: ok({ items: [{ id: '0xdddddddddddddddddddddddddddddddddddddddd', symbol: null, name: null, raw: '1', decimals: 0, explorerUrl: null }], more: false }) }), T1)
    await refreshPrices([W('b2')], m2, (_n, ids) => Promise.resolve({ network: { key: 'ethereum', scope: 'x' }, scopeKind: 'prices', generatedAt: T1, source: 'defillama-coins', quotes: Object.fromEntries(ids.filter((i) => i !== 'native').map((i) => [i, quote(5)])), missing: [], reason: null }))
    expect(Object.keys(priceBook().ethereum?.quotes ?? {})).toContain(USDC)
    expect(priceBook().ethereum?.quotes['0xdddddddddddddddddddddddddddddddddddddddd']?.usd).toBe(5)
    await refreshPrices([w1], m, () => Promise.reject(new Error('down')))
    expect(priceBook().ethereum?.quotes.native?.usd).toBe(2000) // kept
    expect(priceBook(Date.now() + 61 * 60_000).ethereum?.status).toBe('error') // too old to be an estimate
    resetPrices()
  })
  test('a test network is never priced', async () => {
    resetPrices()
    const m = applyResult({}, result('a1', 'ethereum-sepolia'), T1)
    const w = W('a1', { networks: ['ethereum-sepolia'] })
    await refreshPrices([w], m, () => Promise.reject(new Error('must not be called')))
    expect(priceBook()['ethereum-sepolia']?.status).toBe('test-network')
    resetPrices()
  })
})
