import { describe, expect, test } from 'bun:test'
import { createSuiReader } from '../../server/networks/sui'
import { networkByKey, type NetworkDef } from '../../src/shared/networks'
import { NO_WAIT, fakeFetch, type Route } from '../networks/fakes'

const SUI = networkByKey('sui') as NetworkDef
const ADDR = '0x399045933662eaf26bc6266cfc33d81dab4e262790ab00207c3b5eea05d5811d'
const T = (n: string) => `0x${n}::coin::COIN`
const SUI_TYPE = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI'
const WBTC = '0xaafb102dd0902f5055cadecd687fb5b71ca82ef0e0285d90afde828ec58ca96b::btc::BTC'
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC'
const OTHER = '0x2222222222222222222222222222222222222222222222222222222222222222::oth::OTH'
const NODATA = '0x1111111111111111111111111111111111111111111111111111111111111111::alk::ALKIMI'

const run = (routes: Route[]) => {
  const f = fakeFetch(routes)
  return { f, reader: createSuiReader(SUI, { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT }) }
}

describe('[fixture] Sui tokens: every coin carries the decimals of its own metadata', () => {
  test('SUI has 9, the others use their published decimals, a coin without metadata stays raw and says so', async () => {
    const { reader, f } = run([
      { match: (_u, b) => JSON.stringify(b).includes('balances(first'), reply: { data: { address: { balances: { nodes: [
        { coinType: { repr: SUI_TYPE }, totalBalance: '267333798475' },
        { coinType: { repr: WBTC }, totalBalance: '20486' },
        { coinType: { repr: USDC }, totalBalance: '1210355' },
        { coinType: { repr: NODATA }, totalBalance: '922577' },
        { coinType: { repr: T('aa') }, totalBalance: '0' },
        { coinType: { repr: 'bad' }, totalBalance: '5' },
      ] } } } } },
      { match: (_u, b) => JSON.stringify(b).includes('coinMetadata'), reply: (_u: URL, b: unknown) => {
        const q = (b as { query: string }).query
        const data: Record<string, unknown> = {}
        const names: Array<[string, { decimals: number; symbol: string; name: string } | null]> = [[WBTC, { decimals: 8, symbol: 'WBTC', name: 'Wrapped BTC' }], [USDC, { decimals: 6, symbol: 'USDC', name: 'USD Coin' }], [NODATA, null]]
        for (const m of q.matchAll(/(c\d+): coinMetadata\(coinType: "([^"]+)"\)/g)) data[m[1] ?? ''] = names.find(([t]) => t === m[2])?.[1] ?? null
        return { data }
      } },
    ])
    const page = await reader.tokens?.(ADDR, null)
    const by = Object.fromEntries((page?.items ?? []).map((i) => [i.symbol ?? i.id, i]))
    expect(page?.items).toHaveLength(4) // the zero balance and the malformed type are not coins
    expect(by.SUI).toMatchObject({ raw: '267333798475', decimals: 9, name: 'Sui' })
    expect(by.WBTC).toMatchObject({ raw: '20486', decimals: 8, name: 'Wrapped BTC' })
    expect(by.USDC).toMatchObject({ raw: '1210355', decimals: 6 })
    expect(by.ALKIMI).toMatchObject({ raw: '922577', decimals: null }) // no metadata: not guessed
    expect(f.calls.every((c) => c.url.hostname === 'graphql.mainnet.sui.io')).toBe(true)
  })
  test('if the metadata service fails the coins are still listed, with raw amounts and unknown decimals, never zero', async () => {
    const { reader } = run([
      { match: (_u, b) => JSON.stringify(b).includes('balances(first'), reply: { data: { address: { balances: { nodes: [{ coinType: { repr: SUI_TYPE }, totalBalance: '9454656838' }, { coinType: { repr: OTHER }, totalBalance: '20486' }] } } } } },
      { match: (_u, b) => JSON.stringify(b).includes('coinMetadata'), reply: {}, status: 503 },
    ])
    const page = await reader.tokens?.(ADDR, null)
    expect(page?.items.map((i) => [i.raw, i.decimals])).toEqual([['9454656838', 9], ['20486', null]])
  })
})
