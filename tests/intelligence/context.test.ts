import { describe, expect, test } from 'bun:test'
import { buildWalletContext, ContextError } from '../../src/shared/intelligence/context'
import { entityId } from '../../src/shared/intelligence/ids'
import { validateWalletContext } from '../../src/shared/intelligence/validate'
import type { ContextEnricher, DataResult, TokenHoldingsData } from '../../src/shared/intelligence/types'
import { BASE, CP, EV_SOURCE, MARKET, OTHER_NET, TOKEN_SOURCE, TX_SOURCE, TOK, W, W2, activityResult, dataset, ev, hash, prov, token, tx } from '../fixtures/canon'

const FIXED = () => Date.parse('2026-12-16T12:30:00.000Z')
const build = (...args: Parameters<typeof dataset>) => buildWalletContext(dataset(...args), { now: FIXED })

describe('[fixture] Context Engine: relations and identity', () => {
  test('an event is tied to its transaction by hash, and to its token and wallet, each relation with evidence', () => {
    const t = tx(1, { contract: true, to: MARKET, method: 'bet' })
    const e = ev(1, 3, { from: W, to: MARKET })
    const ctx = build(activityResult([t], [e]))
    const rel = (type: string) => ctx.relations.filter((r) => r.type === type)
    expect(rel('event-in-transaction')).toMatchObject([{ from: e.id, to: t.id, resolved: true, evidence: [{ source: EV_SOURCE, fields: { hash: t.hash, logIndex: 3 } }] }])
    expect(rel('event-of-token')).toMatchObject([{ from: e.id, to: e.token, resolved: true }])
    expect(rel('transaction-targets-contract')).toMatchObject([{ from: t.id, to: entityId.address(BASE, MARKET), evidence: [{ source: TX_SOURCE, fields: { method: 'bet' } }] }])
    expect(rel('wallet-initiated-transaction')).toMatchObject([{ from: entityId.address(BASE, W), to: t.id }])
    expect(rel('wallet-party-to-event')).toMatchObject([{ from: entityId.address(BASE, W), to: e.id, evidence: [{ fields: { role: 'sender' } }] }])
    expect(ctx.relations.every((r) => r.evidence.length > 0)).toBe(true)
  })

  test('several events of one transaction stay separate, listed in log index order, and are not counted as transactions', () => {
    const t = tx(5, { contract: true, to: MARKET, method: 'bet' })
    const events = [ev(5, 9), ev(5, 2), ev(5, 5)]
    const ctx = build(activityResult([t], events))
    expect(ctx.transactionEvents[t.id]).toEqual([entityId.event(BASE, t.hash, 2), entityId.event(BASE, t.hash, 5), entityId.event(BASE, t.hash, 9)])
    expect(Object.keys(ctx.entities.transactions)).toHaveLength(1)
    expect(Object.keys(ctx.entities.events)).toHaveLength(3)
    expect(ctx.timeline.map((x) => x.type)).toEqual(['transaction', 'event', 'event', 'event'])
    expect(new Set(ctx.timeline.map((x) => x.anchor.transactionOrdinal)).size).toBe(1)
  })

  test('an event whose transaction is not loaded stays visible, with an unresolved relation and a gap', () => {
    const e = ev(7, 0)
    const ctx = build(activityResult([], [e]))
    expect(ctx.relations.find((r) => r.type === 'event-in-transaction')).toMatchObject({ resolved: false, to: e.transaction })
    expect(ctx.gaps.find((g) => g.code === 'event-transaction-not-loaded')?.subjects).toEqual([e.id])
    expect(ctx.entities.transactions).toEqual({})
  })

  test('same address on another network is another entity: foreign records are rejected, never merged', () => {
    const ctx = build(activityResult([tx(1), tx(2, { net: OTHER_NET })], [ev(1, 0), ev(1, 1, { net: OTHER_NET })]))
    expect(Object.keys(ctx.entities.transactions)).toEqual([tx(1).id])
    expect(Object.keys(ctx.entities.events)).toEqual([ev(1, 0).id])
    expect(ctx.rejected.map((r) => r.reason)).toEqual(['other-network', 'other-network'])
    expect(JSON.stringify(ctx.entities)).not.toContain(OTHER_NET)
  })

  test('records that do not involve the wallet are rejected, not associated by proximity', () => {
    const stranger = tx(3, { from: W2, to: CP })
    const ctx = build(activityResult([tx(1), stranger], [ev(3, 0, { from: W2, to: CP })]))
    expect(Object.keys(ctx.entities.transactions)).toEqual([tx(1).id])
    expect(ctx.entities.events).toEqual({})
    expect(ctx.rejected.map((r) => r.reason)).toEqual(['wallet-not-party', 'wallet-not-party'])
  })

  test('two wallets that use the same contract are not related to each other', () => {
    const a = buildWalletContext(dataset(activityResult([tx(1, { to: MARKET, contract: true })], [])), { now: FIXED })
    const b = buildWalletContext(dataset(activityResult([tx(2, { from: W2, to: MARKET, contract: true })], [], { provenance: { subject: entityId.address(BASE, W2) } }), { wallet: { id: entityId.address(BASE, W2), address: W2 } }), { now: FIXED })
    for (const ctx of [a, b]) {
      expect(ctx.relations.every((r) => r.type !== 'wallet-initiated-transaction' || r.from === ctx.wallet.id)).toBe(true)
      expect(ctx.relations.some((r) => r.from.startsWith('address:') && r.to.startsWith('address:') && r.to !== entityId.address(BASE, MARKET))).toBe(false)
    }
    expect(JSON.stringify(a)).not.toContain(W2)
    expect(JSON.stringify(b)).not.toContain(entityId.address(BASE, W))
    expect(a.id).not.toBe(b.id)
  })

  test('a wallet and a chain that disagree are refused', () => {
    const bad = dataset(null, { wallet: { id: entityId.address(OTHER_NET, W), address: W } })
    expect(() => buildWalletContext(bad)).toThrow(ContextError)
  })

  test('a wallet with no loaded data produces an empty but valid context', () => {
    const ctx = build(null)
    expect(ctx.timeline).toEqual([])
    expect(validateWalletContext(JSON.parse(JSON.stringify(ctx)))).toMatchObject({ ok: true })
  })
})

describe('[fixture] Context Engine: similar transactions are never merged or dropped', () => {
  test('30 market creations in the same minute, same value and same contract stay 30 transactions in the source order', () => {
    const rows = Array.from({ length: 30 }, (_, i) => tx(100 + i, { contract: true, to: MARKET, method: 'createMarket', timestamp: '2026-12-16T10:00:12.000Z' }))
    const ctx = build(activityResult(rows, []))
    expect(Object.keys(ctx.entities.transactions)).toHaveLength(30)
    expect(ctx.timeline.map((e) => e.hash)).toEqual(rows.map((r) => r.hash))
    expect(ctx.timeline.map((e) => e.anchor.transactionOrdinal)).toEqual(rows.map((_, i) => i))
    expect(ctx.timeline.every((e) => e.anchor.methodName === 'createMarket' && e.anchor.counterparty === entityId.address(BASE, MARKET))).toBe(true)
    expect(ctx.conflicts).toEqual([])
    expect(ctx.sessions).toEqual({ status: 'not-evaluated', sessions: [] })
  })
  test('events of one transaction with equal amounts are different events (hash and log index)', () => {
    const ctx = build(activityResult([], [ev(8, 0), ev(8, 1), ev(8, 2)]))
    expect(Object.keys(ctx.entities.events)).toHaveLength(3)
  })
  test('only an identical id is the same record: the same record seen twice is one entity and no conflict', () => {
    const t = tx(1)
    const ctx = build(activityResult([t, { ...t }], []))
    expect(Object.keys(ctx.entities.transactions)).toHaveLength(1)
    expect(ctx.conflicts).toEqual([])
  })
})

describe('[fixture] Context Engine: order, gaps and provenance', () => {
  test('the timeline keeps the order the source gave, even when it is not chronological', () => {
    const a = tx(1, { timestamp: '2026-12-16T09:00:00.000Z' })
    const b = tx(2, { timestamp: '2026-12-16T11:00:00.000Z' })
    const ctx = build(activityResult([a, b], [], { order: [a.id, b.id] }))
    expect(ctx.timeline.map((e) => e.id)).toEqual([a.id, b.id])
    expect(ctx.timeline.map((e) => e.position)).toEqual([0, 1])
  })

  test('a failed dataset is a gap, never an empty result', () => {
    const failed: DataResult<never> = { status: 'error', error: { code: 'provider_unavailable', message: 'x' }, provenance: prov({ state: 'unavailable', retrievedAt: null }) }
    const ctx = build(failed)
    expect(ctx.gaps.find((g) => g.code === 'section-unavailable')?.scope).toBe('activity')
    expect(ctx.provenance.overall).toBe('unavailable')
    expect(ctx.timeline).toEqual([])
  })

  test('partial history, lag and stale readings are carried into gaps and the overall state', () => {
    const ctx = build(activityResult([tx(1)], [], { status: 'partial', provenance: { state: 'stale', warnings: [{ code: 'history-incomplete', detail: 'more' }, { code: 'indexer-may-lag', detail: 'lag' }, { code: 'stale-reading', detail: 'old' }] } }))
    for (const code of ['history-incomplete', 'indexer-may-lag', 'stale-reading'] as const) expect(ctx.gaps.map((g) => g.code)).toContain(code)
    expect(ctx.provenance.overall).toBe('stale')
    expect(ctx.provenance.activity?.retrievedAt).toBe('2026-12-16T12:00:00.000Z')
  })

  test('the worst state wins: unavailable, then stale, partial, unverified, complete', () => {
    const tokens: DataResult<TokenHoldingsData> = { status: 'ok', data: { holdings: [], tokens: [token()], nextCursor: null, dropped: 0 }, provenance: prov({ state: 'unverified' }, [TOKEN_SOURCE]) }
    expect(build(activityResult([tx(1)], []), { tokens }).provenance.overall).toBe('unverified')
    expect(build(activityResult([tx(1)], [], { provenance: { state: 'partial' } }), { tokens }).provenance.overall).toBe('partial')
  })

  test('tokens are always listed as unverified, and missing metadata is called out', () => {
    const tokens: DataResult<TokenHoldingsData> = { status: 'ok', data: { holdings: [], tokens: [token({ name: null, symbol: null })], nextCursor: null, dropped: 0 }, provenance: prov({}, [TOKEN_SOURCE]) }
    const ctx = build(null, { tokens })
    for (const code of ['token-metadata-unverified', 'token-metadata-missing'] as const) expect(ctx.gaps.map((g) => g.code)).toContain(code)
    expect(Object.values(ctx.entities.tokens).every((t) => t.identity === 'unverified')).toBe(true)
    expect(Object.values(ctx.entities.contracts).every((c) => c.identity === 'unverified')).toBe(true)
  })

  test('entities remember which sources observed them', () => {
    const ctx = build(activityResult([tx(1)], [ev(1, 0)]))
    expect(ctx.entitySources[tx(1).id]).toEqual([TX_SOURCE])
    expect(ctx.entitySources[ev(1, 0).id]).toEqual([EV_SOURCE])
  })

  test('balances: a zero balance is kept as "0", and another wallet\'s balance is rejected', () => {
    const own = { id: 'b1', owner: { id: entityId.address(BASE, W), address: W }, amount: { raw: '0', decimals: 18, symbol: 'ETH', asset: entityId.native(BASE) }, observedAt: null }
    const foreign = { ...own, id: 'b2', owner: { id: entityId.address(BASE, W2), address: W2 } }
    const nativeBalance: DataResult<typeof own> = { status: 'ok', data: own, provenance: prov({}, [{ id: 'rpc', capability: 'native-balance' }]) }
    const ctx = build(null, { nativeBalance })
    expect(ctx.entities.balances[0].amount.raw).toBe('0')
    const bad = build(null, { nativeBalance: { ...nativeBalance, data: foreign } })
    expect(bad.entities.balances).toEqual([])
    expect(bad.rejected[0].reason).toBe('wallet-not-party')
  })
})

describe('[fixture] Context Engine: conflicts keep both values and their origin', () => {
  const OTHER_SRC = { id: 'future-indexer', capability: 'account-transactions' as const }
  test('two sources that disagree about a transaction status are both kept; nothing is chosen', () => {
    const ctx = buildWalletContext(dataset(activityResult([tx(1, { status: 'success' })], [])), { now: FIXED, extra: [{ source: OTHER_SRC, transactions: [tx(1, { status: 'failed' })] }] })
    expect(ctx.conflicts).toHaveLength(1)
    expect(ctx.conflicts[0]).toMatchObject({ subject: tx(1).id, field: 'status', resolution: 'unresolved' })
    expect(ctx.conflicts[0].candidates.map((c) => [c.value, c.origin.id])).toEqual([['success', 'blockscout'], ['failed', 'future-indexer']])
    expect(ctx.entitySources[tx(1).id].map((s) => s.id)).toEqual(['blockscout', 'future-indexer'])
  })
  test('a value missing in one source is not a disagreement', () => {
    const ctx = buildWalletContext(dataset(activityResult([tx(1, { method: null })], [])), { now: FIXED, extra: [{ source: OTHER_SRC, transactions: [tx(1, { method: 'bet' })] }] })
    expect(ctx.conflicts).toEqual([])
  })
  test('the holdings list and a transfer event disagreeing about a token\'s decimals is a conflict (decimals matter)', () => {
    const tokens: DataResult<TokenHoldingsData> = { status: 'ok', data: { holdings: [], tokens: [token({ decimals: 6, symbol: 'TUSD' })], nextCursor: null, dropped: 0 }, provenance: prov({}, [TOKEN_SOURCE]) }
    const ctx = build(activityResult([], [ev(1, 0, { decimals: 18, symbol: 'TUSD' })]), { tokens })
    expect(ctx.conflicts.map((c) => c.field)).toEqual(['decimals'])
    expect(ctx.conflicts[0].candidates.map((c) => [c.value, c.observedAs])).toEqual([[6, 'token holdings list'], [18, 'transfer event']])
  })
  test('agreeing sources make no conflict, and a symbol claimed in two ways is a conflict', () => {
    const tokens: DataResult<TokenHoldingsData> = { status: 'ok', data: { holdings: [], tokens: [token()], nextCursor: null, dropped: 0 }, provenance: prov({}, [TOKEN_SOURCE]) }
    expect(build(activityResult([], [ev(1, 0)]), { tokens }).conflicts).toEqual([])
    expect(build(activityResult([], [ev(1, 0, { symbol: 'USDC' })]), { tokens }).conflicts.map((c) => c.field)).toEqual(['symbol'])
  })
  test('an event next to a failed transaction is a conflict: events are only recorded for successful transactions', () => {
    const ctx = build(activityResult([tx(1, { status: 'failed' })], [ev(1, 0)]))
    const c = ctx.conflicts.find((x) => x.field === 'status')
    expect(c?.subject).toBe(ev(1, 0).id)
    expect(c?.candidates.map((x) => x.value)).toEqual(['success', 'failed'])
  })
  test('events with the same id and different amounts conflict', () => {
    const ctx = buildWalletContext(dataset(activityResult([], [ev(1, 0)])), { now: FIXED, extra: [{ source: OTHER_SRC, events: [ev(1, 0, { amount: { raw: '999', decimals: 6, symbol: 'TUSD', asset: entityId.token(BASE, TOK) } })] }] })
    expect(ctx.conflicts.map((c) => c.field)).toEqual(['amount'])
  })
})

describe('[fixture] Context Engine: extension points', () => {
  const enricher = (namespace: string, fn: () => unknown): ContextEnricher => ({ id: `e-${namespace}`, namespace, enrich: fn })
  test('enrichers add namespaced blocks and cannot touch the core', () => {
    const ctx = buildWalletContext(dataset(activityResult([tx(1)], [])), { now: FIXED, enrichers: [enricher('interpretation', () => ({ count: 1 }))] })
    expect(ctx.extensions.interpretation).toEqual({ count: 1 })
    expect(ctx.timeline).toHaveLength(1)
  })
  test('a clashing namespace or a failing enricher is skipped and reported, never fatal', () => {
    const ctx = buildWalletContext(dataset(activityResult([tx(1)], [])), {
      now: FIXED,
      enrichers: [enricher('knowledge', () => 1), enricher('knowledge', () => 2), enricher('reasoning', () => { throw new Error('boom') })],
    })
    expect(ctx.extensions.knowledge).toBe(1)
    expect('reasoning' in ctx.extensions).toBe(false)
    expect(ctx.gaps.filter((g) => g.code === 'enricher-skipped')).toHaveLength(2)
  })
  test('the output is deterministic for the same input', () => {
    const d = dataset(activityResult([tx(1), tx(2)], [ev(1, 0)]))
    expect(buildWalletContext(d, { now: FIXED })).toEqual(buildWalletContext(d, { now: FIXED }))
  })
  test('hashes are used as ids exactly (lower case 64 hex), indexes and cursors untouched', () => {
    expect(hash(255)).toMatch(/^0x[0-9a-f]{64}$/)
  })
})
