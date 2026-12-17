import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { TTL } from '../../server/engine/engine'
import { entityId } from '../../src/shared/intelligence/ids'
import { validateWalletDataSet } from '../../src/shared/intelligence/validate'
import { HASH_1, HASH_2, OTHER, TOKEN_A, WALLET, page, tokenRow, transferRow, txRow } from '../fixtures/blockscout'
import { CHAIN, makeLayer } from '../fixtures/layer'
import { rejectionCode } from '../fixtures/helpers'

const request = { chain: 'base-sepolia', address: WALLET }
const BASE = 'eip155:84532'

describe('[fixture] Data Intelligence Layer: normalization and provenance', () => {
  test('a complete wallet read gives canonical records, valid at the boundary, with provenance on every dataset', async () => {
    const { layer } = makeLayer()
    const data = await layer.getWalletData(request)
    expect(validateWalletDataSet(data)).toEqual({ ok: true, value: data })
    expect(data.schema).toBe('meridian.data/1')
    expect(data.chain).toEqual({ id: 'chain:eip155:84532', key: 'base-sepolia', caip2: BASE, name: 'Base Sepolia' })
    expect(data.wallet).toEqual({ id: `address:${BASE}:${WALLET}`, address: WALLET })
    for (const result of [data.nativeBalance, data.tokens, data.activity]) {
      expect(result?.provenance.chain).toBe('chain:eip155:84532')
      expect(result?.provenance.subject).toBe(data.wallet.id)
      expect(result?.provenance.derivation).toBe('direct')
      expect(result?.provenance.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    }
    expect(data.nativeBalance?.provenance.sources).toEqual([{ id: 'rpc', capability: 'native-balance' }])
    expect(data.tokens?.provenance.sources).toEqual([{ id: 'blockscout', capability: 'token-holdings' }])
    expect(data.activity?.provenance.sources.map((s) => s.capability)).toEqual(['account-transactions', 'token-transfers'])
  })

  test('amounts stay exact: huge raw values, different decimals, unknown decimals', async () => {
    const huge = '123456789012345678901234567890123'
    const { layer } = makeLayer(
      {
        listTokens: () =>
          Promise.resolve(
            page([tokenRow({ address: TOKEN_A, decimals: '18', value: huge }), tokenRow({ address: '0x5555555555555555555555555555555555555555', decimals: '0', value: '42', symbol: 'ZERO' }), tokenRow({ address: '0x6666666666666666666666666666666666666666', decimals: null, value: '7', symbol: 'NODEC' })]),
          ),
      },
      { balance: () => Promise.resolve(1n) },
    )
    const data = await layer.getWalletData(request)
    if (data.tokens?.status !== 'ok' && data.tokens?.status !== 'partial') throw new Error('expected tokens')
    const byId = Object.fromEntries(data.tokens.data.holdings.map((h) => [h.amount.asset, h.amount]))
    expect(byId[entityId.token(BASE, TOKEN_A)]).toMatchObject({ raw: huge, decimals: 18 })
    expect(byId[entityId.token(BASE, '0x5555555555555555555555555555555555555555')]).toMatchObject({ raw: '42', decimals: 0 })
    expect(byId[entityId.token(BASE, '0x6666666666666666666666666666666666666666')]).toMatchObject({ raw: '7', decimals: null })
    expect(typeof Object.values(byId)[0].raw).toBe('string')
    if (data.nativeBalance?.status !== 'ok') throw new Error('expected balance')
    expect(data.nativeBalance.data.amount).toEqual({ raw: '1', decimals: 18, symbol: 'ETH', asset: 'native:eip155:84532' })
  })

  test('a balance of zero is a reported value, not an empty result and not a failure', async () => {
    const { layer } = makeLayer({}, { balance: () => Promise.resolve(0n) })
    const { nativeBalance } = await layer.getWalletData(request)
    expect(nativeBalance?.status).toBe('ok')
    expect(nativeBalance?.status === 'ok' && nativeBalance.data.amount.raw).toBe('0')
    expect(nativeBalance?.provenance.state).toBe('complete')
  })

  test('tokens: no tokens is "empty" (an answer); a failed source is "error" (never "empty"); both are different from each other', async () => {
    const empty = await makeLayer({ listTokens: () => Promise.resolve(page([])) }).layer.getWalletData(request)
    expect(empty.tokens?.status).toBe('empty')
    expect(empty.tokens?.provenance.state).toBe('complete')
    const broken = await makeLayer({ listTokens: () => Promise.reject(new EngineError('provider_unavailable')) }).layer.getWalletData(request)
    expect(broken.tokens?.status).toBe('error')
    expect(broken.tokens?.provenance.state).toBe('unavailable')
    expect(broken.tokens?.status === 'error' && broken.tokens.error.code).toBe('provider_unavailable')
    expect(JSON.stringify(broken.tokens)).not.toContain('"items":[]')
  })

  test('activity: an empty history is "empty"; failed lists are never read as "no activity"', async () => {
    const none = { listTransactions: () => Promise.resolve(page([])), listTokenTransfers: () => Promise.resolve(page([])) }
    const empty = await makeLayer(none).layer.getWalletData(request)
    expect(empty.activity?.status).toBe('empty')
    const down = () => Promise.reject(new EngineError('provider_timeout'))
    const allFailed = await makeLayer({ listTransactions: down, listTokenTransfers: down }).layer.getWalletData(request)
    expect(allFailed.activity).toMatchObject({ status: 'error', error: { code: 'provider_timeout' } })
    const oneFailed = await makeLayer({ listTransactions: () => Promise.resolve(page([])), listTokenTransfers: down }).layer.getWalletData(request)
    expect(oneFailed.activity?.status).toBe('partial')
    expect(oneFailed.activity?.provenance.state).toBe('partial')
    expect(oneFailed.activity?.provenance.warnings.map((w) => w.code)).toContain('partial-source')
  })

  test('more pages mean "partial", with a cursor preserved exactly and the lag warning always present', async () => {
    const { layer } = makeLayer({
      listTokens: () => Promise.resolve(page([tokenRow()], { block_number: 9, index: 1 })),
      listTransactions: () => Promise.resolve(page([txRow()], { block_number: 8, index: 2 })),
    })
    const data = await layer.getWalletData(request)
    expect(data.tokens?.status).toBe('partial')
    expect(data.tokens?.provenance.state).toBe('partial')
    expect(data.tokens?.status === 'partial' && data.tokens.data.nextCursor).toBe(Buffer.from(JSON.stringify({ block_number: 9, index: 1 })).toString('base64url'))
    expect(data.activity?.status).toBe('partial')
    for (const code of ['indexer-may-lag', 'history-incomplete'] as const) expect(data.activity?.provenance.warnings.map((w) => w.code)).toContain(code)
  })

  test('token identity is always unverified, and the dataset says so', async () => {
    const data = await makeLayer().layer.getWalletData(request)
    if (data.tokens?.status !== 'ok') throw new Error('expected tokens')
    expect(data.tokens.data.tokens.every((t) => t.identity === 'unverified')).toBe(true)
    expect(data.tokens.provenance.state).toBe('unverified')
    expect(data.tokens.provenance.warnings.map((w) => w.code)).toContain('metadata-unverified')
  })

  test('missing name, symbol or decimals stay null and are flagged, never invented', async () => {
    const { layer } = makeLayer({ listTokens: () => Promise.resolve(page([tokenRow({ name: null, symbol: null, decimals: 'abc' })])) })
    const data = await layer.getWalletData(request)
    if (data.tokens?.status !== 'ok') throw new Error('expected tokens')
    expect(data.tokens.data.tokens[0]).toMatchObject({ name: null, symbol: null, decimals: null, flags: ['missing-metadata'] })
  })

  test('dropped rows are counted and reported, not silently lost', async () => {
    const { layer } = makeLayer({ listTokens: () => Promise.resolve(page([tokenRow(), tokenRow(), tokenRow({ address: 'bad', value: '1' })])) })
    const data = await layer.getWalletData(request)
    expect(data.tokens?.provenance.warnings.map((w) => w.code)).toContain('records-dropped')
    expect(data.tokens?.status === 'ok' && data.tokens.data.dropped).toBe(2)
  })

  test('activity: transactions and token events are separate records, tied by hash and log index, in the source order', async () => {
    const { layer } = makeLayer({
      listTransactions: () => Promise.resolve(page([txRow({ hash: HASH_2, from: WALLET, to: TOKEN_A, types: ['contract_call'], method: 'transfer', timestamp: '2026-12-16T12:00:00Z' })])),
      listTokenTransfers: () => Promise.resolve(page([transferRow({ hash: HASH_2, logIndex: 4, from: WALLET, to: OTHER, timestamp: '2026-12-16T12:00:00Z' }), transferRow({ hash: HASH_1, logIndex: 0, from: OTHER, to: WALLET, timestamp: '2026-12-16T13:00:00Z' })])),
    })
    const data = await layer.getWalletData(request)
    if (data.activity?.status === 'error' || !data.activity) throw new Error('expected activity')
    const { transactions, events, order } = data.activity.data
    // The plain token call keeps its transaction record AND its event record: nothing is merged away here.
    expect(transactions.map((t) => t.hash)).toEqual([HASH_2])
    expect(events.map((e) => [e.hash, e.logIndex])).toEqual([[HASH_1, 0], [HASH_2, 4]])
    expect(events[1].transaction).toBe(transactions[0].id)
    expect(order[0]).toBe(entityId.event(BASE, HASH_1, 0)) // newest first
    expect(new Set(order).size).toBe(order.length)
    expect(events[1].amount).toMatchObject({ raw: '20000000', decimals: 6, symbol: 'TUSD', asset: entityId.token(BASE, TOKEN_A) })
  })

  test('a transaction value of "0" is kept as "0"; a transfer row has no transaction value at all', async () => {
    const { layer } = makeLayer({ listTransactions: () => Promise.resolve(page([txRow({ types: ['contract_call'], method: 'approve', value: '0' })])) })
    const data = await layer.getWalletData(request)
    if (data.activity?.status === 'error' || !data.activity) throw new Error('expected activity')
    expect(data.activity.data.transactions[0].value).toEqual({ raw: '0', decimals: 18, symbol: 'ETH', asset: 'native:eip155:84532' })
    expect(data.activity.data.events[0].amount.raw).toBe('20000000')
  })

  test('hash, block and time are kept exactly as the source gave them', async () => {
    const { layer } = makeLayer({ listTransactions: () => Promise.resolve(page([txRow({ hash: HASH_1, block: 72526630, timestamp: '2026-12-16T13:19:54.000000Z' })])) })
    const data = await layer.getWalletData(request)
    if (data.activity?.status === 'error' || !data.activity) throw new Error('expected activity')
    const tx = data.activity.data.transactions[0]
    expect(tx).toMatchObject({ hash: HASH_1, timestamp: '2026-12-16T13:19:54.000Z', block: { number: 72526630, id: 'block:eip155:84532:72526630' }, toKind: 'unknown' })
  })

  test('a stale reading is returned as stale with the time of the last good reading', async () => {
    let now = 50_000_000
    let down = false
    const { layer } = makeLayer({}, { now: () => now, balance: () => (down ? Promise.reject(new EngineError('provider_unavailable')) : Promise.resolve(2n)) })
    const first = await layer.getWalletData(request)
    now += TTL.balanceMs + 1000
    down = true
    const second = await layer.getWalletData(request)
    expect(second.nativeBalance?.status).toBe('ok')
    expect(second.nativeBalance?.provenance.state).toBe('stale')
    expect(second.nativeBalance?.provenance.retrievedAt).toBe(first.nativeBalance?.provenance.retrievedAt)
    expect(second.nativeBalance?.provenance.warnings.map((w) => w.code)).toContain('stale-reading')
  })
})

describe('[fixture] Data Intelligence Layer: requests, isolation and cache', () => {
  test('refuses unknown, planned and mainnet chains, bad addresses and bad cursors before any source is called', async () => {
    const { layer, calls } = makeLayer()
    expect(await rejectionCode(layer.getWalletData({ ...request, chain: 'ethereum-sepolia' }))).toBe('unsupported_chain')
    expect(await rejectionCode(layer.getWalletData({ ...request, chain: 8453 }))).toBe('unsupported_chain')
    expect(await rejectionCode(layer.getWalletData({ ...request, chain: 'base' }))).toBe('unsupported_chain')
    expect(await rejectionCode(layer.getWalletData({ ...request, address: '0x123' }))).toBe('invalid_address')
    expect(await rejectionCode(layer.getWalletData({ ...request, tokensCursor: '%%%' }))).toBe('invalid_parameter')
    expect(await rejectionCode(layer.getWalletData({ ...request, activityCursor: Buffer.from('{"t":null,"r":null}').toString('base64url') }))).toBe('invalid_parameter')
    expect(calls).toEqual({ balance: 0, tokens: 0, txs: 0, transfers: 0 })
  })

  test('accepts the chain by key, CAIP-2 id or chain id', async () => {
    const { layer } = makeLayer()
    for (const chain of ['base-sepolia', 'eip155:84532', 84532, '84532']) expect((await layer.getWalletData({ ...request, chain })).chain.caip2).toBe(BASE)
  })

  test('only the Base Sepolia binding exists', () => {
    const { layer } = makeLayer()
    expect(layer.chains().map((c) => c.key)).toEqual(['base-sepolia'])
    expect(layer.sources().map((s) => s.id)).toEqual(['rpc', 'blockscout'])
    expect(CHAIN.status).toBe('active')
  })

  test('a second read, and a screen read of the same wallet, share one provider call', async () => {
    const { layer, calls, engine } = makeLayer()
    await layer.getWalletData(request)
    await layer.getWalletData(request)
    await engine.getOverview(WALLET) // what the wallet endpoints do
    expect(calls).toEqual({ balance: 1, tokens: 1, txs: 1, transfers: 1 })
  })

  test('another wallet is read fresh and never receives the first wallet\'s data', async () => {
    const { layer, calls } = makeLayer()
    const a = await layer.getWalletData(request)
    const b = await layer.getWalletData({ ...request, address: OTHER })
    expect(calls.balance).toBe(2)
    expect(a.wallet.id).not.toBe(b.wallet.id)
    // The layer labels every dataset with the wallet that was asked for. (The fake source answers the same rows for any address;
    // deciding that a row does not belong to the wallet is the job of the Context Engine, tested there.)
    expect(b.nativeBalance?.status === 'ok' && b.nativeBalance.data.owner.id).toBe(b.wallet.id)
    expect(b.nativeBalance?.provenance.subject).toBe(b.wallet.id)
  })

  test('invalidating a wallet forces the next read to the sources, and only that wallet', async () => {
    const { layer, calls } = makeLayer()
    await layer.getWalletData(request)
    await layer.getWalletData({ ...request, address: OTHER })
    expect(layer.invalidateWallet('base-sepolia', WALLET)).toBeGreaterThanOrEqual(3)
    await layer.getWalletData(request)
    await layer.getWalletData({ ...request, address: OTHER })
    expect(calls.balance).toBe(3)
  })

  test('refresh bypasses a fresh entry once it is old enough', async () => {
    let now = 90_000_000
    const { layer, calls } = makeLayer({}, { now: () => now })
    await layer.getWalletData(request)
    now += TTL.minRefreshMs + 1
    await layer.getWalletData({ ...request, refresh: true })
    expect(calls.balance).toBe(2)
  })

  test('include limits what is read', async () => {
    const { layer, calls } = makeLayer()
    const data = await layer.getWalletData({ ...request, include: ['nativeBalance'] })
    expect(data.tokens).toBeNull()
    expect(data.activity).toBeNull()
    expect(calls).toEqual({ balance: 1, tokens: 0, txs: 0, transfers: 0 })
  })

  test('with the indexer turned off, its capabilities are "provider_disabled" without any call, and the balance still works', async () => {
    const { layer, calls } = makeLayer({}, { indexer: false })
    const data = await layer.getWalletData(request)
    expect(data.nativeBalance?.status).toBe('ok')
    expect(data.tokens).toMatchObject({ status: 'error', error: { code: 'provider_disabled' } })
    expect(data.activity).toMatchObject({ status: 'error', error: { code: 'provider_disabled' } })
    expect(data.tokens?.provenance.state).toBe('unavailable')
    expect(calls.tokens + calls.txs + calls.transfers).toBe(0)
  })

  test('pagination: the next page is read with the cursor exactly as it was given', async () => {
    const seen: unknown[] = []
    const { layer } = makeLayer({ listTransactions: (_a, cursor) => (seen.push(cursor), Promise.resolve(page([txRow()], cursor ? null : { block_number: 5, index: 1 }))), listTokenTransfers: () => Promise.resolve(page([])) })
    const first = await layer.getWalletData(request)
    if (first.activity?.status !== 'partial') throw new Error('expected partial')
    const cursor = first.activity.data.nextCursor ?? ''
    const second = await layer.getWalletData({ ...request, activityCursor: cursor, include: ['activity'] })
    expect(second.activity?.status).toBe('ok')
    expect(seen).toEqual([null, { block_number: 5, index: 1 }])
  })
})
