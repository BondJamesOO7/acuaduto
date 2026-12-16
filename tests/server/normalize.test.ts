import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { mergeActivity, normalizeTransactionsPage, normalizeTransfersPage, directionOf } from '../../server/engine/normalize/activity'
import { cleanText, httpsUrl } from '../../server/engine/normalize/guards'
import { normalizeTokensPage } from '../../server/engine/normalize/tokens'
import { HASH_1, HASH_2, HASH_3, OTHER, TOKEN_A, TOKEN_B, WALLET, page, tokenRow, transferRow, txRow } from '../fixtures/blockscout'

const EXPLORER = 'https://sepolia.basescan.org'
const w = WALLET as `0x${string}`

describe('normalizeTokensPage', () => {
  test('reads name, symbol, decimals, contract, amount and logo', () => {
    const result = normalizeTokensPage(page([tokenRow({ icon: 'https://cdn.example.test/logo.png' })]))
    expect(result.dropped).toBe(0)
    expect(result.items[0]).toMatchObject({ standard: 'ERC-20', contract: TOKEN_A, name: 'Test Dollar', symbol: 'TUSD', decimals: 6, raw: '1500000', formatted: '1.5', logoUrl: 'https://cdn.example.test/logo.png', flags: [] })
  })

  test('missing metadata keeps the token, flags it, and makes no formatted amount when decimals are unknown', () => {
    const { items } = normalizeTokensPage(page([tokenRow({ name: null, symbol: null, decimals: null })]))
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ name: null, symbol: null, decimals: null, formatted: null, raw: '1500000' })
    expect(items[0].flags).toContain('missing-metadata')
  })

  test.each(['abc', '-1', '99', '', '6.5'])('invalid decimals %p are treated as unknown', (decimals) => {
    const { items } = normalizeTokensPage(page([tokenRow({ decimals })]))
    expect(items[0].decimals).toBeNull()
    expect(items[0].formatted).toBeNull()
  })

  test('zero balances and NFTs are left out without counting as errors', () => {
    const result = normalizeTokensPage(page([tokenRow({ value: '0' }), tokenRow({ type: 'ERC-721', address: TOKEN_B })]))
    expect(result.items).toHaveLength(0)
    expect(result.dropped).toBe(0)
  })

  test('duplicates and malformed rows are dropped and counted', () => {
    const result = normalizeTokensPage(page([tokenRow(), tokenRow(), tokenRow({ address: 'nope', value: '5' }), tokenRow({ address: TOKEN_B, value: 'x' }), 'junk', null, { token: 5 }]))
    expect(result.items).toHaveLength(1)
    expect(result.dropped).toBe(6)
  })

  test('possible spam is flagged and listed last', () => {
    const result = normalizeTokensPage(page([tokenRow({ address: TOKEN_B, name: 'Claim 500 USDC at www.free-money.xyz', symbol: 'FREE' }), tokenRow()]))
    expect(result.items.map((t) => t.contract)).toEqual([TOKEN_A, TOKEN_B])
    expect(result.items[1].flags).toContain('possible-spam')
  })

  test('unsafe text is cleaned and an http logo is refused', () => {
    const { items } = normalizeTokensPage(page([tokenRow({ name: 'Evil\u202Etoken\u0000 <img onerror=x>', symbol: 'S'.repeat(80), icon: 'http://insecure.example.test/a.png' })]))
    expect(items[0].name).not.toContain('\u202E')
    expect(items[0].name).not.toContain('\u0000')
    expect(items[0].symbol?.length).toBeLessThanOrEqual(24)
    expect(items[0].logoUrl).toBeNull()
  })

  test('a response that is not a page is a bad response', () => {
    for (const bad of [null, 'x', {}, { items: 'no' }]) expect(() => normalizeTokensPage(bad)).toThrow(EngineError)
  })

  test('the next page parameters are validated before they are kept', () => {
    expect(normalizeTokensPage(page([], { block_number: 5, index: 1 })).next).toEqual({ block_number: 5, index: 1 })
    expect(normalizeTokensPage(page([], { 'BAD KEY': 1 })).next).toBeNull()
    expect(normalizeTokensPage(page([], { block_number: '../etc' })).next).toBeNull()
  })

  test('big raw amounts stay exact', () => {
    const { items } = normalizeTokensPage(page([tokenRow({ decimals: '18', value: '123456789012345678901234567890' })]))
    expect(items[0].formatted).toBe('123456789012.34567890123456789')
  })
})

describe('directionOf', () => {
  test('outgoing, incoming, self and other', () => {
    expect(directionOf(WALLET, OTHER, WALLET)).toBe('outgoing')
    expect(directionOf(OTHER, WALLET, WALLET)).toBe('incoming')
    expect(directionOf(WALLET, WALLET.toUpperCase().replace('0X', '0x'), WALLET)).toBe('self')
    expect(directionOf(OTHER, TOKEN_A, WALLET)).toBe('other')
    expect(directionOf(null, null, WALLET)).toBe('other')
  })
})

describe('normalizeTransactionsPage', () => {
  test('a native transfer out: kind, direction, value, status, time, link', () => {
    const { items } = normalizeTransactionsPage(page([txRow({ value: '1500000000000000000' })]), w, EXPLORER)
    expect(items[0]).toMatchObject({
      hash: HASH_1,
      kind: 'native-transfer',
      direction: 'outgoing',
      status: 'success',
      timestamp: '2026-12-16T13:19:54.000Z',
      blockNumber: 72526630,
      from: WALLET,
      to: OTHER,
      explorerUrl: `${EXPLORER}/tx/${HASH_1}`,
    })
    expect(items[0].asset).toEqual({ type: 'native', symbol: 'ETH', decimals: 18, raw: '1500000000000000000', formatted: '1.5' })
  })

  test('an incoming transfer', () => {
    const { items } = normalizeTransactionsPage(page([txRow({ from: OTHER, to: WALLET, value: '1' })]), w, EXPLORER)
    expect(items[0].direction).toBe('incoming')
  })

  test('a contract call carries its method and no asset when it moved no ETH', () => {
    const { items } = normalizeTransactionsPage(page([txRow({ types: ['contract_call', 'token_transfer'], method: 'transfer', to: TOKEN_A })]), w, EXPLORER)
    expect(items[0]).toMatchObject({ kind: 'contract-call', method: 'transfer', asset: null })
  })

  test('a contract creation has no recipient', () => {
    const { items } = normalizeTransactionsPage(page([txRow({ to: null, types: ['contract_creation'], created: { hash: TOKEN_B } })]), w, EXPLORER)
    expect(items[0]).toMatchObject({ kind: 'contract-creation', to: null })
  })

  test('failed and pending statuses', () => {
    const rows = [txRow({ status: 'error' }), txRow({ hash: HASH_2, status: null, block: null, timestamp: null })]
    const { items } = normalizeTransactionsPage(page(rows), w, EXPLORER)
    expect(items.map((i) => i.status)).toEqual(['failed', 'pending'])
    expect(items[1].timestamp).toBeNull()
  })

  test('malformed rows are dropped and counted, valid ones are kept', () => {
    const rows = [txRow({ hash: 'nope' }), txRow({ value: 'abc' }), 'junk', txRow({ hash: HASH_3 })]
    const result = normalizeTransactionsPage(page(rows), w, EXPLORER)
    expect(result.items).toHaveLength(1)
    expect(result.dropped).toBe(3)
  })

  test('an invalid timestamp becomes null instead of a wrong date', () => {
    expect(normalizeTransactionsPage(page([txRow({ timestamp: 'not a date' })]), w, EXPLORER).items[0].timestamp).toBeNull()
  })

  test('the method text is cleaned', () => {
    expect(normalizeTransactionsPage(page([txRow({ method: 'a\u202Eb'.repeat(50) })]), w, EXPLORER).items[0].method?.length).toBeLessThanOrEqual(64)
  })
})

describe('normalizeTransfersPage', () => {
  test('an incoming token transfer with decimals and symbol', () => {
    const { items } = normalizeTransfersPage(page([transferRow()]), w, EXPLORER)
    expect(items[0]).toMatchObject({ id: `${HASH_2}:0`, kind: 'token-transfer', direction: 'incoming', status: 'success', method: 'transfer' })
    expect(items[0].asset).toEqual({ type: 'token', symbol: 'TUSD', contract: TOKEN_A, decimals: 6, raw: '20000000', formatted: '20' })
  })

  test('NFTs and malformed rows are not shown as token transfers', () => {
    const result = normalizeTransfersPage(page([transferRow({ tokenType: 'ERC-721' }), transferRow({ logIndex: 'x' }), transferRow({ value: '-5' })]), w, EXPLORER)
    expect(result.items).toHaveLength(0)
    expect(result.dropped).toBe(2)
  })

  test('missing decimals mean no formatted amount', () => {
    const { items } = normalizeTransfersPage(page([transferRow({ decimals: null, token: { address_hash: TOKEN_A, symbol: 'X', decimals: null, type: 'ERC-20' } })]), w, EXPLORER)
    expect(items[0].asset?.formatted).toBeNull()
  })
})

describe('mergeActivity', () => {
  test('a plain token send appears once, as the transfer, with the transaction method and status', () => {
    const txs = normalizeTransactionsPage(page([txRow({ hash: HASH_2, types: ['contract_call', 'token_transfer'], method: 'transfer', to: TOKEN_A, status: 'ok' })]), w, EXPLORER).items
    const transfers = normalizeTransfersPage(page([transferRow({ hash: HASH_2, from: WALLET, to: OTHER, method: null })]), w, EXPLORER).items
    const merged = mergeActivity(txs, transfers)
    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({ kind: 'token-transfer', direction: 'outgoing', method: 'transfer' })
  })

  test('a transaction that also moves ETH is kept next to its token transfer', () => {
    const txs = normalizeTransactionsPage(page([txRow({ hash: HASH_2, value: '5', types: ['contract_call'] })]), w, EXPLORER).items
    const transfers = normalizeTransfersPage(page([transferRow({ hash: HASH_2 })]), w, EXPLORER).items
    expect(mergeActivity(txs, transfers)).toHaveLength(2)
  })

  test('sorted newest first, pending first, and unique by id', () => {
    const txs = normalizeTransactionsPage(
      page([txRow({ hash: HASH_1, timestamp: '2026-12-16T10:00:00Z' }), txRow({ hash: HASH_3, status: null, block: null, timestamp: null }), txRow({ hash: HASH_1, timestamp: '2026-12-16T10:00:00Z' })]),
      w,
      EXPLORER,
    ).items
    const transfers = normalizeTransfersPage(page([transferRow({ hash: HASH_2, timestamp: '2026-12-16T12:00:00Z' })]), w, EXPLORER).items
    expect(mergeActivity(txs, transfers).map((i) => i.hash)).toEqual([HASH_3, HASH_2, HASH_1])
  })

  test('a token transfer received from a transaction the wallet did not send is still listed', () => {
    const transfers = normalizeTransfersPage(page([transferRow({ hash: HASH_3 })]), w, EXPLORER).items
    expect(mergeActivity([], transfers)).toHaveLength(1)
  })
})

describe('mergeActivity: transactions that are more than a plain token call', () => {
  test('a bet that moves tokens keeps the bet row and the transfer row, both with the real transaction status', () => {
    const MARKET = '0x6666666666666666666666666666666666666666'
    const txs = normalizeTransactionsPage(page([txRow({ hash: HASH_2, from: WALLET, to: MARKET, types: ['contract_call', 'token_transfer'], method: 'bet', status: 'error' })]), w, EXPLORER).items
    const transfers = normalizeTransfersPage(page([transferRow({ hash: HASH_2, from: WALLET, to: MARKET, method: 'bet' })]), w, EXPLORER).items
    const merged = mergeActivity(txs, transfers)
    expect(merged).toHaveLength(2)
    expect(merged.map((m) => m.id).sort()).toEqual([HASH_2, `${HASH_2}:0`].sort())
    expect(merged.every((m) => m.status === 'failed' && m.statusBasis === 'indexer')).toBe(true)
  })
  test('transaction rows carry no log index, transfer rows carry theirs', () => {
    expect(normalizeTransactionsPage(page([txRow()]), w, EXPLORER).items[0].logIndex).toBeNull()
    expect(normalizeTransfersPage(page([transferRow({ logIndex: 7 })]), w, EXPLORER).items[0].logIndex).toBe(7)
  })
})

describe('guards', () => {
  test('cleanText strips control and direction characters and caps length', () => {
    expect(cleanText('a\u0007b\u202Ec', 10)).toBe('a b c')
    expect(cleanText('x'.repeat(100), 5)).toBe('xxxxx')
    expect(cleanText('   ', 5)).toBeNull()
    expect(cleanText(5, 5)).toBeNull()
  })
  test('httpsUrl keeps only plain https URLs', () => {
    expect(httpsUrl('https://cdn.example.test/a.png')).toBe('https://cdn.example.test/a.png')
    for (const bad of ['http://x.test/a', 'javascript:alert(1)', 'data:image/png;base64,AAA', 'https://u:p@x.test/a', 'https://localhost/a', 5, `https://x.test/${'a'.repeat(600)}`]) expect(httpsUrl(bad)).toBeNull()
  })
})
