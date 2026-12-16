import { describe, expect, test } from 'bun:test'
import { NO_FILTERS, assetKey, assetOptions, countEvents, eventsInTransaction, filterActivity, hasActiveFilters, presentTypes } from '../../src/shared/activityFilter'
import { appendActivity } from '../../src/shared/activity'
import { TYPE_LABELS } from '../../src/features/wallets/format'
import { translations } from '../../src/lib/translations'
import type { ActivityType } from '../../src/shared/interpret'
import { HASH_1, HASH_2, OTHER, TOKEN_A, WALLET, sampleHistory, txItems, transferItems } from '../fixtures/activityItems'
import { transferRow, txRow } from '../fixtures/blockscout'

const en = (type: ActivityType) => TYPE_LABELS[type]
const pt = (type: ActivityType) => translations.pt[TYPE_LABELS[type]] ?? TYPE_LABELS[type]
const history = sampleHistory()
const find = (filters: Partial<typeof NO_FILTERS>, labelOf = en) => filterActivity(history, { ...NO_FILTERS, ...filters }, labelOf)

describe('filterActivity', () => {
  test('no filters returns every row in the original order', () => {
    expect(find({}).map((i) => i.id)).toEqual(history.map((i) => i.id))
    expect(hasActiveFilters(NO_FILTERS)).toBe(false)
  })
  test('by type', () => {
    expect(find({ type: 'approval' }).map((i) => i.method)).toEqual(['approve'])
    expect(find({ type: 'bet' })).toHaveLength(1)
    expect(find({ type: 'create-market' })).toHaveLength(1)
    expect(find({ type: 'transfer-received' })).toHaveLength(1)
  })
  test('by status', () => {
    expect(find({ status: 'failed' }).map((i) => i.method)).toEqual(['bet'])
    expect(find({ status: 'pending' }).map((i) => i.method)).toEqual(['resolve'])
    expect(find({ status: 'success' }).length).toBe(history.length - 2)
  })
  test('by asset: ETH, a token contract, and rows with no asset are excluded', () => {
    expect(find({ asset: 'native' }).map((i) => i.hash)).toEqual([HASH_1])
    expect(find({ asset: TOKEN_A.toLowerCase() }).map((i) => i.hash)).toEqual([HASH_2])
    expect(find({ asset: '0x0000000000000000000000000000000000000001' })).toHaveLength(0)
  })
  test('text search needs no exact match: partial words, case, hash and address fragments', () => {
    expect(find({ query: 'APPR' }).map((i) => i.method)).toEqual(['approve'])
    expect(find({ query: 'createmark' })).toHaveLength(1)
    expect(find({ query: HASH_1.slice(0, 12) }).map((i) => i.hash)).toEqual([HASH_1])
    expect(find({ query: '0x6666' }).length).toBe(3)
    expect(find({ query: 'tusd' }).map((i) => i.hash)).toEqual([HASH_2])
    expect(find({ query: 'tusd received' })).toHaveLength(1)
    expect(find({ query: 'tusd bet' })).toHaveLength(0)
  })
  test('search by the type name works in Portuguese, with or without accents', () => {
    expect(find({ query: 'aprovação' }, pt).map((i) => i.method)).toEqual(['approve'])
    expect(find({ query: 'aprovacao' }, pt).map((i) => i.method)).toEqual(['approve'])
    expect(find({ query: 'aposta' }, pt)).toHaveLength(1)
  })
  test('filters combine, and clearing them brings every row back', () => {
    expect(find({ type: 'bet', status: 'success' })).toHaveLength(0)
    expect(find({ type: 'bet', status: 'failed', query: 'bet' })).toHaveLength(1)
    const active = { ...NO_FILTERS, query: 'zzz' }
    expect(hasActiveFilters(active)).toBe(true)
    expect(filterActivity(history, NO_FILTERS, en)).toHaveLength(history.length)
  })
  test('whitespace only is not a filter', () => {
    expect(hasActiveFilters({ ...NO_FILTERS, query: '   ' })).toBe(false)
    expect(find({ query: '   ' })).toHaveLength(history.length)
  })
})

describe('options and counts', () => {
  test('only types, assets and statuses present in the loaded rows are offered', () => {
    expect(presentTypes(history).sort()).toEqual(['approval', 'bet', 'contract-interaction', 'create-market', 'transfer-received', 'transfer-sent'])
    expect(assetOptions(history)).toEqual([{ key: 'native', label: 'ETH' }, { key: TOKEN_A.toLowerCase(), label: 'TUSD' }])
    expect(assetKey(history.find((i) => i.method === 'approve') ?? history[0])).toBeNull()
  })
  test('events and transactions are counted separately', () => {
    const txs = txItems([txRow({ hash: HASH_2, from: WALLET, to: OTHER, types: ['contract_call'], method: 'bet', value: '1' })])
    const transfers = transferItems([transferRow({ hash: HASH_2, from: WALLET, to: OTHER }), transferRow({ hash: HASH_2, logIndex: 1, from: WALLET, to: OTHER })])
    const rows = [...txs, ...transfers]
    expect(countEvents(rows)).toEqual({ events: 3, transactions: 1 })
    expect(eventsInTransaction(rows, HASH_2)).toBe(3)
    expect(eventsInTransaction(rows, HASH_1)).toBe(0)
  })
})

describe('paging never loses or repeats a row', () => {
  test('appending a page with overlap keeps one copy, newest first, and filters still apply', () => {
    const first = history.slice(0, 3)
    const second = history.slice(2)
    const all = appendActivity(first, second)
    expect(all.map((i) => i.id)).toEqual(history.map((i) => i.id))
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length)
    expect(filterActivity(all, { ...NO_FILTERS, type: 'create-market' }, en)).toHaveLength(1)
  })
  test('two events of one transaction are different rows (unique by hash and log index)', () => {
    const transfers = transferItems([transferRow({ hash: HASH_2, logIndex: 0 }), transferRow({ hash: HASH_2, logIndex: 1 })])
    expect(appendActivity(transfers, transfers)).toHaveLength(2)
    expect(transfers.map((t) => t.logIndex)).toEqual([0, 1])
  })
  test('rows with the same value, time and address but different hashes are not merged', () => {
    const rows = txItems([txRow({ hash: HASH_1, value: '5' }), txRow({ hash: HASH_2, value: '5' })])
    expect(appendActivity(rows, [])).toHaveLength(2)
  })
})
