import { describe, expect, test } from 'bun:test'
import { buildWalletContext } from '../../src/shared/intelligence/context'
import { validateWalletContext, validateWalletDataSet } from '../../src/shared/intelligence/validate'
import { getWalletContext } from '../../server/intelligence/index'
import { OTHER_NET, activityResult, dataset, ev, tx } from '../fixtures/canon'
import { HASH_1, HASH_2, OTHER, TOKEN_A, WALLET, page, transferRow, txRow } from '../fixtures/blockscout'
import { makeLayer } from '../fixtures/layer'
import { rejectionCode } from '../fixtures/helpers'

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
type Rec = Record<string, unknown>
/** Walks into a JSON value along a path of keys and indexes, and returns the object found there (for tests that tamper with data). */
function dig(root: unknown, ...path: Array<string | number>): Rec {
  let node = root
  for (const key of path) node = (node as Record<string | number, unknown>)[key]
  return node as Rec
}
const FIXED = () => Date.parse('2026-12-16T12:30:00.000Z')

describe('[fixture] runtime validation at the boundaries', () => {
  test('a dataset from the layer is valid, and so is its JSON round trip', async () => {
    const { layer } = makeLayer()
    const data = await layer.getWalletData({ chain: 'base-sepolia', address: WALLET })
    expect(validateWalletDataSet(clone(data)).ok).toBe(true)
  })

  test.each([
    ['a record from another network', (d: Rec) => { const t = dig(d, 'activity', 'data', 'transactions', 0); t.id = String(t.id).replace('84532', '11155111') }],
    ['an amount that is not digits', (d: Rec) => { dig(d, 'activity', 'data', 'events', 0, 'amount').raw = '1.5' }],
    ['an order entry that is not a record', (d: Rec) => { (dig(d, 'activity', 'data').order as unknown[]).push(`tx:eip155:84532:0x${'f'.repeat(64)}`) }],
    ['an unknown status', (d: Rec) => { dig(d, 'activity', 'data', 'transactions', 0).status = 'rejected' }],
    ['a log index that differs from the id', (d: Rec) => { dig(d, 'activity', 'data', 'events', 0).logIndex = 99 }],
    ['a hash that differs from the id', (d: Rec) => { dig(d, 'activity', 'data', 'transactions', 0).hash = `0x${'1'.repeat(64)}` }],
    ['a bad schema', (d: Rec) => { d.schema = 'x' }],
    ['a wallet that is not an address id', (d: Rec) => { dig(d, 'wallet').id = dig(d, 'chain').id }],
    ['a state that does not exist', (d: Rec) => { dig(d, 'tokens', 'provenance').state = 'verified' }],
    ['decimals out of range', (d: Rec) => { dig(d, 'nativeBalance', 'data', 'amount').decimals = 99 }],
  ])('refuses a dataset with %s', async (_name, mutate) => {
    const { layer } = makeLayer()
    const data = clone(await layer.getWalletData({ chain: 'base-sepolia', address: WALLET })) as unknown as Rec
    mutate(data)
    expect(validateWalletDataSet(data).ok).toBe(false)
  })

  test('refuses things that are not datasets at all', () => {
    for (const v of [null, 5, 'x', [], {}, { schema: 'meridian.data/1' }]) expect(validateWalletDataSet(v).ok).toBe(false)
  })

  test('a context is valid after a JSON round trip', () => {
    const ctx = buildWalletContext(dataset(activityResult([tx(1)], [ev(1, 0)])), { now: FIXED })
    expect(validateWalletContext(clone(ctx)).ok).toBe(true)
  })

  test.each([
    ['a timeline entry for an unknown record', (c: Rec) => { (c.timeline as unknown[]).push({ ...dig(c, 'timeline', 0), id: `tx:eip155:84532:0x${'9'.repeat(64)}`, position: 2 }) }],
    ['a timeline whose positions are wrong', (c: Rec) => { dig(c, 'timeline', 0).position = 5 }],
    ['an event list that names an unknown event', (c: Rec) => { const te = dig(c, 'transactionEvents'); (te[Object.keys(te)[0]] as unknown[]).push(`event:eip155:84532:0x${'9'.repeat(64)}:0`) }],
    ['a relation marked resolved with no target', (c: Rec) => { const r = dig(c, 'relations', 0); r.to = `tx:eip155:84532:0x${'9'.repeat(64)}`; r.resolved = true }],
    ['a relation with no evidence', (c: Rec) => { dig(c, 'relations', 0).evidence = [] }],
    ['a relation to another network', (c: Rec) => { dig(c, 'relations', 0).to = `tx:eip155:11155111:0x${'9'.repeat(64)}` }],
    ['a conflict with one candidate', (c: Rec) => { c.conflicts = [{ id: 'x', subject: 'tx', field: 'f', candidates: [{ value: 1 }], resolution: 'unresolved' }] }],
    ['a conflict that claims to be resolved', (c: Rec) => { c.conflicts = [{ id: 'x', subject: 'tx', field: 'f', candidates: [{ value: 1 }, { value: 2 }], resolution: 'resolved' }] }],
    ['sessions that were evaluated', (c: Rec) => { dig(c, 'sessions').status = 'evaluated' }],
    ['a key that differs from its id', (c: Rec) => { const t = dig(c, 'entities', 'transactions'); const k = Object.keys(t)[0]; t[`tx:eip155:84532:0x${'7'.repeat(64)}`] = t[k]; delete t[k] }],
  ])('refuses a context with %s', (_name, mutate) => {
    const ctx = clone(buildWalletContext(dataset(activityResult([tx(1)], [ev(1, 0)])), { now: FIXED })) as unknown as Rec
    mutate(ctx)
    expect(validateWalletContext(ctx).ok).toBe(false)
  })
})

describe('[fixture] layer to context, end to end', () => {
  test('a context built from the layer relates events to their transactions by hash and log index', async () => {
    const { layer } = makeLayer({
      listTransactions: () => Promise.resolve(page([txRow({ hash: HASH_2, from: WALLET, to: TOKEN_A, types: ['contract_call'], method: 'transfer' })])),
      listTokenTransfers: () => Promise.resolve(page([transferRow({ hash: HASH_2, logIndex: 2, from: WALLET, to: OTHER })])),
    })
    const ctx = await getWalletContext(layer, { chain: 'base-sepolia', address: WALLET })
    expect(validateWalletContext(clone(ctx)).ok).toBe(true)
    const eventId = `event:eip155:84532:${HASH_2}:2`
    expect(ctx.transactionEvents[`tx:eip155:84532:${HASH_2}`]).toEqual([eventId])
    expect(ctx.relations.find((r) => r.type === 'event-in-transaction')).toMatchObject({ from: eventId, resolved: true })
    expect(ctx.gaps.map((g) => g.code)).not.toContain('event-transaction-not-loaded')
    expect(ctx.entities.balances).toHaveLength(2)
  })

  test('a failed indexer is carried into the context as a gap, with the balance intact', async () => {
    const down = () => Promise.reject(new Error('x'))
    const { layer } = makeLayer({ listTokens: down, listTransactions: down, listTokenTransfers: down })
    const ctx = await getWalletContext(layer, { chain: 'base-sepolia', address: WALLET })
    expect(ctx.entities.balances).toHaveLength(1)
    expect(ctx.gaps.filter((g) => g.code === 'section-unavailable').map((g) => g.scope).sort()).toEqual(['activity', 'tokens'])
    expect(ctx.provenance.overall).toBe('unavailable')
  })

  test('a failed transaction next to its transfer event is surfaced as a conflict, not hidden', async () => {
    const { layer } = makeLayer({
      listTransactions: () => Promise.resolve(page([txRow({ hash: HASH_2, from: WALLET, to: TOKEN_A, types: ['contract_call'], method: 'transfer', status: 'error' })])),
      listTokenTransfers: () => Promise.resolve(page([transferRow({ hash: HASH_2, logIndex: 0, from: WALLET, to: OTHER })])),
    })
    const ctx = await getWalletContext(layer, { chain: 'base-sepolia', address: WALLET })
    expect(ctx.conflicts.map((c) => c.field)).toEqual(['status'])
    expect(ctx.conflicts[0].resolution).toBe('unresolved')
  })

  test('requests for a chain that is not enabled are refused', async () => {
    const { layer } = makeLayer()
    expect(await rejectionCode(getWalletContext(layer, { chain: 'ethereum-sepolia', address: WALLET }))).toBe('unsupported_chain')
    expect(OTHER_NET).toBe('eip155:11155111')
  })

  test('the screens and the core read the same wallet with one provider call each', async () => {
    const { layer, calls, engine } = makeLayer()
    const overview = await engine.getOverview(WALLET)
    const ctx = await getWalletContext(layer, { chain: 'base-sepolia', address: WALLET })
    expect(calls).toEqual({ balance: 1, tokens: 1, txs: 1, transfers: 1 })
    // Same facts through both paths.
    const balance = overview.nativeBalance.status === 'ok' ? overview.nativeBalance.data.raw : null
    expect(ctx.entities.balances.find((b) => b.amount.asset === 'native:eip155:84532')?.amount.raw).toBe(balance ?? '')
    expect(overview.activity.status === 'ok' && overview.activity.data.items.map((i) => i.hash).sort()).toEqual(
      [...new Set([...Object.values(ctx.entities.transactions), ...Object.values(ctx.entities.events)].map((e) => e.hash))].sort(),
    )
    expect(HASH_1).toMatch(/^0x/)
  })
})
