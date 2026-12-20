import { describe, expect, test } from 'bun:test'
import { consolidate, exposureOf, forWallet } from '../../src/features/portfolio/engine'
import type { PriceBook, SavedWallet, WalletNetworkInput } from '../../src/features/portfolio/model'
import { DEFAULT_SETTINGS, MIN_GAP_MS, diffSnapshots, historyOf, recordSnapshot, snapshotOf, type Snapshot } from '../../src/features/portfolio/snapshots'
import { MAX_WALLETS, addWallet, getWallets, parseWallets, removeWallet, resetWallets, walletsKey } from '../../src/features/portfolio/store'

// FIXTURES: reads shaped like the real ones, to prove how a portfolio is put together, kept honest and compared over time.
const EVM_A = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045'
const EVM_B = '0x8894e0a0c962cb723c1976a4421c95949be2d4e3'
const wallet = (id: string, address: string, networks: string[], family: SavedWallet['family'] = 'evm'): SavedWallet => ({ id: `${family}:${address}`.replace(/.*/, id), label: id, origin: 'manual', included: true, family, address, networks, addedAt: '2026-12-20T00:00:00.000Z' })
const W1 = wallet('w1', EVM_A, ['ethereum', 'base'])
const W2 = wallet('w2', EVM_B, ['ethereum', 'bnb'])
const ok = <T,>(data: T) => ({ status: 'ok' as const, data })
const eth = (raw: string) => ok({ raw, decimals: 18, symbol: 'ETH' })
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const token = (id: string, symbol: string, raw: string, decimals = 6) => ({ id, symbol, name: symbol, raw, decimals, explorerUrl: null })
const prices: PriceBook = {
  ethereum: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null }, [USDC]: { usd: 1, symbol: 'USDC', confidence: 0.99, at: null } } },
  base: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null } } },
  bnb: { status: 'ok', quotes: {} },
  'ethereum-sepolia': { status: 'test-network', quotes: {} },
}
const input = (walletId: string, networkKey: string, over: Partial<WalletNetworkInput> = {}): WalletNetworkInput => ({ walletId, networkKey, balance: eth('0'), tokens: ok({ items: [], more: false }), positions: { status: 'unsupported', reason: 'x' }, ...over })

describe('[fixture] consolidation counts every asset once, in the right place', () => {
  const inputs = [
    input('w1', 'ethereum', { balance: eth('1000000000000000000'), tokens: ok({ items: [token(USDC, 'USDC', '500000000')], more: false }) }),
    input('w2', 'ethereum', { balance: eth('500000000000000000'), tokens: ok({ items: [token(USDC, 'USDC', '250000000')], more: false }) }),
    input('w1', 'base', { balance: eth('2000000000000000000') }),
    input('w2', 'bnb', { balance: ok({ raw: '3000000000000000000', decimals: 18, symbol: 'BNB' }) }),
  ]
  const p = consolidate([W1, W2], inputs, prices, new Date('2026-12-20T12:00:00Z'))
  test('the same asset on the same network is one line with the wallets inside; the same coin on two networks is two lines', () => {
    const ethMain = p.holdings.find((h) => h.networkKey === 'ethereum' && h.assetId === 'native')
    expect(ethMain?.raw).toBe('1500000000000000000')
    expect(ethMain?.wallets.map((w) => `${w.walletId}:${w.raw}`)).toEqual(['w1:1000000000000000000', 'w2:500000000000000000'])
    expect(p.holdings.find((h) => h.networkKey === 'base' && h.assetId === 'native')?.amount).toBe(2)
    expect(p.holdings.filter((h) => h.assetId === USDC)).toHaveLength(1)
    expect(p.holdings.find((h) => h.assetId === USDC)?.raw).toBe('750000000')
  })
  test('the total is the sum of the priced lines; an asset without a price is listed, unvalued, and not counted as zero', () => {
    // 1.5 ETH + 2 ETH at 2000, 750 USDC at 1. BNB has no price.
    expect(p.totalUsd).toBeCloseTo(7750, 6)
    const bnb = p.holdings.find((h) => h.networkKey === 'bnb')
    expect(bnb).toMatchObject({ valueUsd: null, priceStatus: 'no-price' })
    expect(p.unpricedCount).toBe(1)
    expect(p.pricedCount).toBe(3)
  })
  test('by network: value and share, with the network that has no priced value at zero share and flagged unpriced', () => {
    expect(p.byNetwork.map((n) => n.networkKey)).toEqual(['base', 'ethereum', 'bnb'])
    expect(p.byNetwork[0]?.share).toBeCloseTo(4000 / 7750, 6)
    expect(p.byNetwork.reduce((s, n) => s + n.share, 0)).toBeCloseTo(1, 6)
    expect(p.byNetwork.find((n) => n.networkKey === 'bnb')).toMatchObject({ valueUsd: 0, unpriced: 1, testnet: false })
    expect(p.wallets).toBe(2)
    expect(p.networks).toBe(3)
  })
  test('a test network is never priced and never in the total', () => {
    const t = consolidate([W1], [input('w1', 'ethereum-sepolia', { balance: eth('5000000000000000000') })], prices)
    expect(t.holdings[0]).toMatchObject({ valueUsd: null, priceStatus: 'test-network' })
    expect(t.totalUsd).toBe(0)
    expect(t.byNetwork[0]).toMatchObject({ testnet: true, valueUsd: 0 })
  })
  test('a price the source itself is unsure of is not counted, and a failed price lookup is not read as zero', () => {
    const low: PriceBook = { ethereum: { status: 'ok', quotes: { native: { usd: 999999, symbol: 'ETH', confidence: 0.3, at: null } } } }
    expect(consolidate([W1], [input('w1', 'ethereum', { balance: eth('1000000000000000000') })], low).holdings[0]).toMatchObject({ valueUsd: null, priceStatus: 'low-confidence' })
    expect(consolidate([W1], [input('w1', 'ethereum', { balance: eth('1000000000000000000') })], { ethereum: { status: 'error', quotes: {} } }).holdings[0]).toMatchObject({ valueUsd: null, priceStatus: 'price-failed' })
  })
  test('a failed read leaves no holding, says so in the coverage, and the portfolio is not "complete"', () => {
    const f = consolidate([W1], [input('w1', 'ethereum', { balance: { status: 'error', code: 'provider_rate_limited' }, tokens: { status: 'error', code: 'provider_timeout' } })], prices)
    expect(f.holdings).toEqual([])
    expect(f.totalUsd).toBe(0)
    expect(f.coverage).toMatchObject({ complete: false, failed: 1 })
    expect(f.coverage.entries[0]).toMatchObject({ balance: 'error', tokens: 'error' })
  })
  test('a short list of well-known tokens, or a list with more pages, is partial coverage even when it answered', () => {
    expect(consolidate([W1], [input('w1', 'base', { balance: eth('1') })], prices).coverage.entries[0]?.tokens).toBe('known-list') // Base checks only well-known tokens
    expect(consolidate([W1], [input('w1', 'ethereum', { balance: eth('1'), tokens: ok({ items: [], more: true }) })], prices).coverage.entries[0]?.tokens).toBe('limited')
    expect(consolidate([W1], [input('w1', 'ethereum', { balance: eth('1') })], prices).coverage.entries[0]?.tokens).toBe('ok')
    expect(consolidate([W1], [input('w1', 'base', { balance: eth('1') })], prices).coverage.limited).toBe(1)
  })
})

describe('[fixture] staking and other layers are separate lines and never counted twice', () => {
  const HYPE = (kind: string, raw: string, counted = true) => ({ id: `hl:${kind}`, networkKey: 'hyperevm', layer: 'hypercore' as const, protocol: 'hyperliquid-staking' as const, kind: kind as 'delegated', assetId: 'hypercore:HYPE', symbol: 'HYPE', raw, decimals: 8, counted, details: kind === 'delegated' ? { validator: '0x000000000056f99d36b6f2e0c51fd41496bbacb8', lockedUntil: null } : {} })
  const book: PriceBook = { hyperevm: { status: 'ok', quotes: { native: { usd: 60, symbol: 'HYPE', confidence: 0.99, at: null }, 'hypercore:HYPE': { usd: 60, symbol: 'HYPE', confidence: 0.99, at: null } } }, cardano: { status: 'ok', quotes: { native: { usd: 0.1, symbol: 'ADA', confidence: 0.99, at: null } } } }
  test('HYPE on the HyperEVM, delegated HYPE and pending withdrawals on HyperCore are different money in different places', () => {
    const p = consolidate([W1], [input('w1', 'hyperevm', { balance: ok({ raw: '2000000000000000000', decimals: 18, symbol: 'HYPE' }), positions: ok({ positions: [HYPE('delegated', '1000000000'), HYPE('undelegated', '100000000'), HYPE('pending-withdrawal', '500000000'), HYPE('rewards', '48958109', false)], notes: [] }) })], book)
    const by = (k: string) => p.holdings.find((h) => h.positionKind === k)
    expect(p.holdings.find((h) => h.assetId === 'native')).toMatchObject({ category: 'liquid', layer: 'native-chain', amount: 2 })
    expect(by('delegated')).toMatchObject({ category: 'staking', layer: 'hypercore', amount: 10, counted: true })
    expect(by('pending-withdrawal')?.amount).toBe(5)
    // Rewards are already inside the staking balance: shown, valued, but outside the total.
    expect(by('rewards')).toMatchObject({ counted: false })
    expect(by('rewards')?.valueUsd).toBeGreaterThan(0)
    expect(p.totalUsd).toBeCloseTo((2 + 10 + 1 + 5) * 60, 6)
    expect(p.byCategory.staking).toBeCloseTo((10 + 1 + 5) * 60, 6)
  })
  test('a Cardano delegation does not move funds: it is shown, and the balance is counted once', () => {
    const delegated = { id: 'ada:d', networkKey: 'cardano', layer: 'native-chain' as const, protocol: 'cardano-delegation' as const, kind: 'delegated' as const, assetId: 'native', symbol: 'ADA', raw: '201602222356', decimals: 6, counted: false, details: { pool: 'pool1x', scope: 'stake-account' as const } }
    const rewards = { ...delegated, id: 'ada:r', kind: 'rewards' as const, raw: '55523265', counted: true }
    const p = consolidate([wallet('c', 'addr1q', ['cardano'], 'cardano')], [input('c', 'cardano', { balance: ok({ raw: '27146649894', decimals: 6, symbol: 'ADA' }), positions: ok({ positions: [delegated, rewards], notes: ['stake-account-wide'] }) })], book)
    expect(p.totalUsd).toBeCloseTo((27146.649894 + 55.523265) * 0.1, 4) // balance + available rewards; the 201,602 ADA delegated is not added
    expect(p.holdings.find((h) => h.positionKind === 'delegated')).toMatchObject({ counted: false })
  })
  test('delegations to two validators are two lines; the same validator across wallets is one', () => {
    const d = (v: string, raw: string) => ({ ...HYPE('delegated', raw), id: `d:${v}`, details: { validator: v, lockedUntil: null } })
    const p = consolidate([W1, W2], [input('w1', 'hyperevm', { positions: ok({ positions: [d('0xaaa', '100'), d('0xbbb', '200')], notes: [] }) }), input('w2', 'hyperevm', { positions: ok({ positions: [d('0xaaa', '300')], notes: [] }) })], book)
    const lines = p.holdings.filter((h) => h.positionKind === 'delegated')
    expect(lines.map((l) => `${l.details.validator}:${l.raw}`).sort()).toEqual(['0xaaa:400', '0xbbb:200'])
  })
})

describe('[fixture] exposure says what it can see and what it cannot', () => {
  const book: PriceBook = { ethereum: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null }, [USDC]: { usd: 1, symbol: 'USDC', confidence: 0.99, at: null }, '0xFAKE000000000000000000000000000000000001': { usd: 1, symbol: 'USDC', confidence: 0.99, at: null } } } }
  test('a stablecoin is known by its contract, not its name; a token calling itself USDC is just "other"', () => {
    const fake = '0xFAKE000000000000000000000000000000000001'
    const p = consolidate([W1], [input('w1', 'ethereum', { balance: eth('1000000000000000000'), tokens: ok({ items: [token(USDC, 'USDC', '1000000000'), token(fake, 'USDC', '500000000')], more: false }) })], book)
    const e = exposureOf(p)
    expect(e.byClass.stablecoin.valueUsd).toBeCloseTo(1000, 6)
    expect(e.byClass.other.valueUsd).toBeCloseTo(500, 6)
    expect(e.byClass.native.valueUsd).toBeCloseTo(2000, 6)
    expect(e.byFamily[0]?.family).toBe('ETH')
    expect(e.topAssetShare).toBeCloseTo(2000 / 3500, 6)
    expect(e.indirect).toBe('not-available')
  })
  test('staked and pending money is counted as locked, apart from the asset classes', () => {
    const hl = (kind: string, raw: string) => ({ id: kind, networkKey: 'hyperevm', layer: 'hypercore' as const, protocol: 'hyperliquid-staking' as const, kind: kind as 'delegated', assetId: 'hypercore:HYPE', symbol: 'HYPE', raw, decimals: 8, counted: true, details: {} })
    const b: PriceBook = { hyperevm: { status: 'ok', quotes: { native: { usd: 10, symbol: 'HYPE', confidence: 0.99, at: null }, 'hypercore:HYPE': { usd: 10, symbol: 'HYPE', confidence: 0.99, at: null } } } }
    const p = consolidate([W1], [input('w1', 'hyperevm', { balance: ok({ raw: '1000000000000000000', decimals: 18, symbol: 'HYPE' }), positions: ok({ positions: [hl('delegated', '300000000'), hl('undelegated', '100000000')], notes: [] }) })], b)
    const e = exposureOf(p)
    expect(e.lockedShare).toBeCloseTo(30 / 50, 6) // 3 HYPE delegated out of 1 + 3 + 1
    expect(e.byFamily[0]?.family).toBe('HYPE') // all of it is exposure to HYPE, wherever it sits
  })
})

describe('the followed addresses: simple, safe, no duplicates, never converted', () => {
  test('an address is added once, in its own family, with a name; a second time or another family\'s text is refused', () => {
    resetWallets()
    const a = addWallet({ label: '  Savings  ', address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' })
    expect(a).toMatchObject({ ok: true, wallet: { label: 'Savings', family: 'evm', address: EVM_A } })
    expect(addWallet({ address: '0xd8da6bf26964af9d7eed9e03e53415d37aa96045' })).toEqual({ ok: false, reason: 'already-followed' })
    expect(addWallet({ address: 'not an address' })).toEqual({ ok: false, reason: 'invalid-address' })
    expect(addWallet({ address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', networks: ['solana'] })).toEqual({ ok: false, reason: 'wrong-network' }) // an EVM address is never read as a Solana one
    const sol = addWallet({ address: 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ' })
    expect(sol).toMatchObject({ ok: true, wallet: { family: 'solana', networks: ['solana'] } })
    expect(getWallets()).toHaveLength(2)
    removeWallet(getWallets()[0]?.id ?? '')
    expect(getWallets()).toHaveLength(1)
    resetWallets()
  })
  test('an EVM address is read on the EVM networks only, and the default set has no test network', () => {
    resetWallets()
    const r = addWallet({ address: EVM_A })
    expect(r.ok && r.wallet.networks).toEqual(['ethereum', 'base', 'avalanche', 'bnb', 'hyperevm'])
    expect(addWallet({ address: EVM_B, networks: ['solana', 'sui'] })).toEqual({ ok: false, reason: 'wrong-network' })
    resetWallets()
  })
  test('there is a limit, and corrupted stored data is ignored entry by entry', () => {
    resetWallets()
    for (let i = 0; i < MAX_WALLETS; i++) addWallet({ address: `0x${i.toString(16).padStart(40, '0')}` })
    expect(addWallet({ address: `0x${'f'.repeat(40)}` })).toEqual({ ok: false, reason: 'limit' })
    resetWallets()
    const stored = JSON.stringify({ wallets: [{ family: 'evm', address: EVM_A, label: 'ok', networks: ['ethereum'] }, { family: 'evm', address: 'bad', label: 'x', networks: ['ethereum'] }, { family: 'solana', address: EVM_A, label: 'x', networks: ['solana'] }, { family: 'evm', address: EVM_B, label: 'x', networks: ['solana'] }, 5, null] })
    expect(parseWallets(stored).map((w) => w.address)).toEqual([EVM_A])
    expect(parseWallets('{not json')).toEqual([])
    expect(parseWallets(null)).toEqual([])
  })
  test('the key of a set of addresses changes with the addresses and networks, not with names', () => {
    expect(walletsKey([W1, W2])).toBe(walletsKey([W2, W1]))
    expect(walletsKey([W1])).not.toBe(walletsKey([{ ...W1, networks: ['ethereum'] }]))
    expect(walletsKey([W1])).toBe(walletsKey([{ ...W1, label: 'renamed' }]))
  })
})

describe('[fixture] history is only what was really recorded', () => {
  const book: PriceBook = { ethereum: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null }, [USDC]: { usd: 1, symbol: 'USDC', confidence: 0.99, at: null } } } }
  const snap = (at: string, ethRaw: string, over: { usdc?: string; price?: number; failTokens?: boolean; key?: string } = {}): Snapshot => {
    const b: PriceBook = { ethereum: { status: 'ok', quotes: { ...book.ethereum?.quotes, native: { usd: over.price ?? 2000, symbol: 'ETH', confidence: 0.99, at: null } } } }
    const inputs = [input('w1', 'ethereum', { balance: eth(ethRaw), tokens: over.failTokens ? { status: 'error', code: 'provider_timeout' } : ok({ items: over.usdc ? [token(USDC, 'USDC', over.usdc)] : [], more: false }) })]
    return snapshotOf(consolidate([W1], inputs, b, new Date(at)), over.key ?? walletsKey([W1]))
  }
  test('a snapshot is kept at most every 30 minutes for the same addresses, and the list is thinned from the old end only', () => {
    const a = snap('2026-12-20T10:00:00Z', '1000000000000000000')
    const b = snap('2026-12-20T10:10:00Z', '1000000000000000000')
    const c = snap('2026-12-20T10:31:00Z', '1000000000000000000')
    let list = recordSnapshot(a, [])
    list = recordSnapshot(b, list)
    expect(list).toHaveLength(1)
    list = recordSnapshot(c, list)
    expect(list).toHaveLength(2)
    expect(MIN_GAP_MS).toBe(1_800_000)
    let many: Snapshot[] = []
    for (let i = 0; i < 500; i++) many = recordSnapshot({ ...a, at: new Date(Date.parse(a.at) + i * 3_600_000).toISOString() }, many)
    expect(many).toHaveLength(400)
    expect(many[0]?.at).toBe(a.at) // the first reading is never dropped
  })
  test('ranges only contain what was recorded; with one point there is nothing to draw', () => {
    const now = Date.parse('2026-12-20T12:00:00Z')
    const list = [snap('2026-11-01T00:00:00Z', '1'), snap('2026-12-10T00:00:00Z', '1'), snap('2026-12-19T20:00:00Z', '1'), snap('2026-12-20T11:00:00Z', '1'), snap('2026-12-20T11:00:00Z', '1', { key: 'other' })]
    expect(historyOf(list, walletsKey([W1]), '24h', now)).toHaveLength(2)
    expect(historyOf(list, walletsKey([W1]), '7d', now)).toHaveLength(2)
    expect(historyOf(list, walletsKey([W1]), '30d', now)).toHaveLength(3)
    expect(historyOf(list, walletsKey([W1]), 'max', now)).toHaveLength(4)
  })
  test('a price move is not described as a movement of funds, and the total is explained', () => {
    const prev = snap('2026-12-20T10:00:00Z', '1000000000000000000')
    const cur = snap('2026-12-20T12:00:00Z', '1000000000000000000', { price: 2200 })
    const r = diffSnapshots(prev, cur)
    expect(r.comparable).toBe(true)
    expect(r.changes).toEqual([])
    expect(r.explanation).toMatchObject({ totalDelta: 200, quantity: 0, price: 200, unexplained: 0 })
  })
  test('a real change of balance is separated into quantity and price, and tiny ones stay below the threshold', () => {
    const prev = snap('2026-12-20T10:00:00Z', '1000000000000000000')
    const cur = snap('2026-12-20T12:00:00Z', '1500000000000000000', { price: 2200 })
    const r = diffSnapshots(prev, cur)
    expect(r.changes).toHaveLength(1)
    expect(r.changes[0]).toMatchObject({ kind: 'balance-up', symbol: 'ETH', before: 1, after: 1.5, certainty: 'confirmed', quantityUsd: 1000 })
    expect(r.explanation.quantity).toBeCloseTo(1000, 6)
    expect(r.explanation.price).toBeCloseTo(1.5 * 200, 6)
    expect(r.explanation.totalDelta).toBeCloseTo(1300, 6)
    const small = diffSnapshots(prev, snap('2026-12-20T12:00:00Z', '1000100000000000000'), DEFAULT_SETTINGS)
    expect(small.changes).toEqual([])
    expect(small.belowThreshold).toBe(1)
  })
  test('a new asset is reported only if the place was read completely before; otherwise it may simply not have been seen', () => {
    const before = snap('2026-12-20T10:00:00Z', '1000000000000000000')
    const after = snap('2026-12-20T12:00:00Z', '1000000000000000000', { usdc: '5000000000' })
    expect(diffSnapshots(before, after).changes.map((c) => `${c.kind}:${c.symbol}:${c.certainty}`)).toEqual(['new-asset:USDC:confirmed'])
    const blind = snap('2026-12-20T10:00:00Z', '1000000000000000000', { failTokens: true })
    const r = diffSnapshots(blind, after)
    expect(r.changes).toEqual([])
    expect(r.uncertain.map((c) => `${c.kind}:${c.certainty}`)).toEqual(['new-asset:uncertain'])
  })
  test('an asset that is no longer found because the lookup failed is "lookup failed", not an exit', () => {
    const had = snap('2026-12-20T10:00:00Z', '1000000000000000000', { usdc: '5000000000' })
    const failed = snap('2026-12-20T12:00:00Z', '1000000000000000000', { failTokens: true })
    const r = diffSnapshots(had, failed)
    expect(r.changes).toEqual([])
    expect(r.uncertain.map((c) => c.kind)).toEqual(['lookup-failed'])
    expect(r.explanation.left).toBe(0)
    const gone = diffSnapshots(had, snap('2026-12-20T12:00:00Z', '1000000000000000000'))
    expect(gone.changes.map((c) => `${c.kind}:${c.certainty}`)).toEqual(['asset-gone:confirmed'])
  })
  test('snapshots of different addresses are not compared, and there is nothing to compare at first', () => {
    expect(diffSnapshots(null, snap('2026-12-20T12:00:00Z', '1'))).toMatchObject({ comparable: false, reason: 'no-earlier' })
    expect(diffSnapshots(snap('2026-12-20T10:00:00Z', '1', { key: 'a' }), snap('2026-12-20T12:00:00Z', '1', { key: 'b' }))).toMatchObject({ comparable: false, reason: 'different-addresses' })
  })
  test('the thresholds are the person\'s: a lower one shows what a higher one hides', () => {
    const prev = snap('2026-12-20T10:00:00Z', '1000000000000000000')
    const cur = snap('2026-12-20T12:00:00Z', '1010000000000000000')
    expect(diffSnapshots(prev, cur, { minPercent: 5, minUsd: 100 }).changes).toEqual([])
    expect(diffSnapshots(prev, cur, { minPercent: 0.5, minUsd: 1 }).changes).toHaveLength(1)
  })
})

describe('[fixture] filtering by address shows that address alone, and the parts add up to the whole', () => {
  const inputs = [
    input('w1', 'ethereum', { balance: eth('1000000000000000000'), tokens: ok({ items: [token(USDC, 'USDC', '500000000')], more: false }) }),
    input('w2', 'ethereum', { balance: eth('500000000000000000'), tokens: ok({ items: [token(USDC, 'USDC', '250000000')], more: false }) }),
    input('w2', 'bnb', { balance: ok({ raw: '3000000000000000000', decimals: 18, symbol: 'BNB' }) }),
  ]
  const p = consolidate([W1, W2], inputs, prices)
  test('each address has its own amounts, total and networks; together they equal the portfolio', () => {
    const a = forWallet(p, 'w1')
    const b = forWallet(p, 'w2')
    expect(a.totalUsd).toBeCloseTo(2500, 6)
    expect(b.totalUsd).toBeCloseTo(1250, 6)
    expect(a.totalUsd + b.totalUsd).toBeCloseTo(p.totalUsd, 6)
    expect(a.holdings.find((h) => h.assetId === 'native')?.raw).toBe('1000000000000000000')
    expect(a.byNetwork.map((n) => n.networkKey)).toEqual(['ethereum'])
    expect(b.byNetwork.map((n) => n.networkKey).sort()).toEqual(['bnb', 'ethereum'])
    expect(a.holdings.every((h) => h.wallets.length === 1 && h.wallets[0]?.walletId === 'w1')).toBe(true)
    expect(a.coverage.entries.every((c) => c.walletId === 'w1')).toBe(true)
    expect(forWallet(p, null)).toBe(p)
  })
})
