import { describe, expect, test } from 'bun:test'
import { createWalletEngine, TTL } from '../../server/engine/engine'
import { EngineError } from '../../server/engine/errors'
import type { BlockscoutPort } from '../../server/engine/providers/blockscout'
import { HASH_1, HASH_2, OTHER, WALLET, page, tokenRow, transferRow, txRow } from '../fixtures/blockscout'
import { rejectionCode } from '../fixtures/helpers'

const w = WALLET as `0x${string}`

function fakes(overrides: Partial<BlockscoutPort> = {}, balance: () => Promise<bigint> = () => Promise.resolve(2_000_000_000_000_000_000n)) {
  const calls = { balance: 0, tokens: 0, txs: 0, transfers: 0 }
  const blockscout: BlockscoutPort = {
    listTokens: () => ((calls.tokens += 1), Promise.resolve(page([tokenRow()]))),
    listTransactions: () => ((calls.txs += 1), Promise.resolve(page([txRow({ value: '5', from: OTHER, to: WALLET })]))),
    listTokenTransfers: () => ((calls.transfers += 1), Promise.resolve(page([transferRow()]))),
    ...overrides,
  }
  const rpc = { getBalance: () => ((calls.balance += 1), balance()) }
  return { calls, blockscout, rpc }
}

describe('wallet engine: overview', () => {
  test('returns real shaped data for every section', async () => {
    const f = fakes()
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout })
    const overview = await engine.getOverview(w)
    expect(overview.chain).toEqual({ key: 'base-sepolia', id: 84532, name: 'Base Sepolia' })
    expect(overview.notes).toEqual({ testnet: true, noPrices: true, historyMayBeIncomplete: true })
    expect(overview.nativeBalance).toMatchObject({ status: 'ok', source: 'rpc', cached: false, data: { raw: '2000000000000000000', formatted: '2', symbol: 'ETH' } })
    expect(overview.tokens).toMatchObject({ status: 'ok', source: 'blockscout' })
    expect(overview.activity.status === 'ok' && overview.activity.data.items.length).toBe(2)
    // No field is a price, a fiat value or a total (the notes only say there are none).
    const keys: string[] = []
    JSON.stringify(overview, (key, value: unknown) => (keys.push(key), value))
    expect(keys.filter((k) => /^(usd|price|fiat|valuation|total|exchange_rate|marketCap|value_usd)/i.test(k))).toEqual([])
  })

  test('an empty wallet is not an error', async () => {
    const f = fakes({ listTokens: () => Promise.resolve(page([])), listTransactions: () => Promise.resolve(page([])), listTokenTransfers: () => Promise.resolve(page([])) }, () => Promise.resolve(0n))
    const overview = await createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout }).getOverview(w)
    expect(overview.nativeBalance.status === 'ok' && overview.nativeBalance.data.formatted).toBe('0')
    expect(overview.tokens.status === 'ok' && overview.tokens.data).toMatchObject({ items: [], complete: true, nextCursor: null })
    expect(overview.activity.status === 'ok' && overview.activity.data).toMatchObject({ items: [], complete: true, warnings: [] })
  })

  test('when the indexer fails the balance is still returned, and each failed section says why', async () => {
    const down = () => Promise.reject(new EngineError('provider_unavailable'))
    const f = fakes({ listTokens: down, listTransactions: down, listTokenTransfers: down })
    const overview = await createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout }).getOverview(w)
    expect(overview.nativeBalance.status).toBe('ok')
    expect(overview.tokens).toMatchObject({ status: 'error', error: { code: 'provider_unavailable' } })
    expect(overview.activity).toMatchObject({ status: 'error', error: { code: 'provider_unavailable' } })
  })

  test('when the RPC fails the tokens and activity are still returned', async () => {
    const f = fakes({}, () => Promise.reject(new EngineError('provider_timeout')))
    const overview = await createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout }).getOverview(w)
    expect(overview.nativeBalance).toMatchObject({ status: 'error', error: { code: 'provider_timeout' } })
    expect(overview.tokens.status).toBe('ok')
    expect(overview.activity.status).toBe('ok')
  })

  test('an unexpected error becomes internal_error with a safe message', async () => {
    const f = fakes({}, () => Promise.reject(new Error('secret stack https://rpc/KEY')))
    const overview = await createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout }).getOverview(w)
    expect(JSON.stringify(overview.nativeBalance)).not.toContain('KEY')
    expect(overview.nativeBalance).toMatchObject({ status: 'error', error: { code: 'internal_error' } })
  })

  test('when only one of the two history lists fails, the other is kept and the gap is stated', async () => {
    const f = fakes({ listTokenTransfers: () => Promise.reject(new EngineError('provider_rate_limited')) })
    const overview = await createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout }).getOverview(w)
    expect(overview.activity.status).toBe('ok')
    if (overview.activity.status === 'ok') {
      expect(overview.activity.data.items).toHaveLength(1)
      expect(overview.activity.data.complete).toBe(false)
      expect(overview.activity.data.warnings).toEqual([{ code: 'provider_rate_limited', message: 'The data provider is limiting requests. Try again in a minute.' }])
    }
  })

  test('turning the indexer off reports provider_disabled and keeps the balance', async () => {
    const f = fakes()
    const overview = await createWalletEngine({ rpc: f.rpc, blockscout: null }).getOverview(w)
    expect(overview.nativeBalance.status).toBe('ok')
    expect(overview.tokens).toMatchObject({ status: 'error', error: { code: 'provider_disabled' } })
    expect(overview.activity).toMatchObject({ status: 'error', error: { code: 'provider_disabled' } })
  })
})

describe('wallet engine: cache', () => {
  test('a second read inside the lifetime is served from memory and calls no provider', async () => {
    const f = fakes()
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout })
    await engine.getOverview(w)
    const again = await engine.getOverview(w)
    expect(again.nativeBalance.cached && again.tokens.cached && again.activity.cached).toBe(true)
    expect(f.calls).toEqual({ balance: 1, tokens: 1, txs: 1, transfers: 1 })
  })

  test('the cache is keyed by wallet: another address is read fresh', async () => {
    const f = fakes()
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout })
    await engine.getOverview(w)
    await engine.getOverview(OTHER)
    expect(f.calls.balance).toBe(2)
  })

  test('data expires, and refresh bypasses a fresh entry once it is old enough', async () => {
    let now = 1_000_000
    const f = fakes()
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout, now: () => now })
    await engine.getOverview(w)
    now += TTL.minRefreshMs - 1
    await engine.getOverview(w, { refresh: true })
    expect(f.calls.balance).toBe(1)
    now += 2
    await engine.getOverview(w, { refresh: true })
    expect(f.calls.balance).toBe(2)
    now += TTL.tokensMs + 1000
    await engine.getOverview(w)
    expect(f.calls.tokens).toBe(3)
  })

  test('a provider error is cached briefly so an outage is not hammered', async () => {
    let now = 5_000_000
    let tries = 0
    const f = fakes({}, () => ((tries += 1), Promise.reject(new EngineError('provider_unavailable'))))
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout, now: () => now })
    await engine.getNativeBalance(w)
    await engine.getNativeBalance(w)
    expect(tries).toBe(1)
    now += TTL.errorMs + 1
    await engine.getNativeBalance(w)
    expect(tries).toBe(2)
  })
})

describe('wallet engine: pagination', () => {
  test('tokens and activity expose a cursor, and the cursor is used for the next page', async () => {
    const seen: unknown[] = []
    const f = fakes({
      listTokens: (_a, cursor) => (seen.push(cursor), Promise.resolve(page([tokenRow()], cursor ? null : { block_number: 7, index: 1 }))),
      listTransactions: (_a, cursor) => Promise.resolve(page([txRow({ hash: cursor ? HASH_2 : HASH_1 })], cursor ? null : { block_number: 9, index: 0 })),
      listTokenTransfers: () => Promise.resolve(page([])),
    })
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout })
    const first = await engine.getTokens(w)
    if (first.status !== 'ok') throw new Error('expected ok')
    expect(first.data.complete).toBe(false)
    expect(first.data.nextCursor).toBeString()
    const second = await engine.getTokens(w, { cursor: first.data.nextCursor ?? '' })
    expect(second.status === 'ok' && second.data.complete).toBe(true)
    expect(seen).toEqual([null, { block_number: 7, index: 1 }])

    const act = await engine.getActivity(w)
    if (act.status !== 'ok') throw new Error('expected ok')
    expect(act.data.complete).toBe(false)
    const next = await engine.getActivity(w, { cursor: act.data.nextCursor ?? '' })
    expect(next.status === 'ok' && next.data.items[0].hash).toBe(HASH_2)
  })

  test('an invalid cursor is refused before any provider call', async () => {
    const f = fakes()
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout })
    expect(await rejectionCode(engine.getTokens(w, { cursor: '!!!' }))).toBe('invalid_parameter')
    expect(f.calls.tokens).toBe(0)
  })
})

describe('wallet engine: a failed update does not erase valid data', () => {
  test('the section keeps its last good data, says the update failed, and keeps the original reading time', async () => {
    let now = 10_000_000
    let fail = false
    const f = fakes({}, () => (fail ? Promise.reject(new EngineError('provider_unavailable')) : Promise.resolve(2n * 10n ** 18n)))
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout, now: () => now })
    const first = await engine.getNativeBalance(w)
    now += TTL.balanceMs + 1000
    fail = true
    const second = await engine.getNativeBalance(w)
    expect(second.status).toBe('ok')
    if (second.status === 'ok' && first.status === 'ok') {
      expect(second.data.formatted).toBe('2')
      expect(second.stale).toEqual({ code: 'provider_unavailable', message: 'The data provider is not available right now.' })
      expect(second.fetchedAt).toBe(first.fetchedAt)
    }
  })
  test('the indexer failing after a good reading keeps tokens and activity too', async () => {
    let now = 20_000_000
    let down = false
    const gate = <T,>(value: () => Promise<T>) => (down ? Promise.reject(new EngineError('provider_timeout')) : value())
    const f = fakes({ listTokens: () => gate(() => Promise.resolve(page([tokenRow()]))), listTransactions: () => gate(() => Promise.resolve(page([txRow()]))), listTokenTransfers: () => gate(() => Promise.resolve(page([]))) })
    const engine = createWalletEngine({ rpc: f.rpc, blockscout: f.blockscout, now: () => now })
    await engine.getOverview(w)
    now += TTL.tokensMs + 1000
    down = true
    const overview = await engine.getOverview(w)
    expect(overview.tokens.status === 'ok' && overview.tokens.data.items).toHaveLength(1)
    expect(overview.tokens.status === 'ok' && overview.tokens.stale?.code).toBe('provider_timeout')
    expect(overview.activity.status === 'ok' && overview.activity.data.items.length).toBeGreaterThan(0)
  })
})
