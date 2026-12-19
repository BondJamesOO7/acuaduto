import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import { createSuiReader } from '../../server/networks/sui'
import { SuiReading } from '../../src/features/network/SuiReading'
import { I18nProvider } from '../../src/lib/i18n'
import { networkByKey, type NetworkDef } from '../../src/shared/networks'
import { interpretSui, type SuiRawTx } from '../../src/shared/sui'
import { NO_WAIT, fakeFetch, type Route } from './fakes'

// Shapes and magnitudes follow what graphql.mainnet.sui.io returned when the fields were inspected (see docs/08-networks.md).
const ME = '0xa7ed68e2130b8a169f1f608200be020104fb52c0ee83ef6787f747d322b9cf70'
const OTHER = '0x' + '77'.repeat(32)
const SUI_COIN = '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI'
const USDC = '0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC'
const GAS = { computation: '107000', storage: '24320000', rebate: '24317568' } // net 109432
const tx = (over: Partial<SuiRawTx> = {}): SuiRawTx => ({
  digest: 'G4GbLbGqXcwtAg1BJhnfLbpo5BNmEMcPxqs4iytio6AC', sender: ME, kind: 'ProgrammableTransaction', commands: [{ kind: 'MoveCall', call: { package: '0x' + 'c7'.repeat(32), module: 'h86261', function: 'h8b64d' } }], commandsTruncated: false,
  status: 'success', errorMessage: null, gas: GAS, balanceChanges: [{ owner: ME, coinType: SUI_COIN, amount: '-109432' }], balanceChangesTruncated: false, ...over,
})
const codes = (v: ReturnType<typeof interpretSui>) => v.readings.map((r) => `${r.code}:${r.epistemic}`)

describe('[fixture] Sui readings come only from fields the service returned', () => {
  test('a balance change equal to the fee is the fee, not a movement; the calls are facts, their names are shown as reported', () => {
    const v = interpretSui(tx(), ME)
    expect(codes(v)).toEqual(['gas-only:interpretation', 'contract-call:fact'])
    expect(v.role).toBe('sender')
    expect(v.gas?.net).toBe('109432')
    expect(v.balanceChanges[0]).toMatchObject({ isGas: true, decimals: 9, symbol: 'SUI' })
    expect(v.calls[0]).toMatchObject({ module: 'h86261', function: 'h8b64d' })
  })
  test('a fee refund larger than the cost is still the fee', () => {
    const v = interpretSui(tx({ gas: { computation: '100000', storage: '72283600', rebate: '79305669' }, balanceChanges: [{ owner: ME, coinType: SUI_COIN, amount: '6922069' }] }), ME)
    expect(codes(v)).toContain('gas-only:interpretation')
  })
  test('assets above the fee leaving the address are an interpretation of the balance, nothing more', () => {
    const v = interpretSui(tx({ balanceChanges: [{ owner: ME, coinType: SUI_COIN, amount: String(-1_000_000_000 - 109432) }] }), ME)
    expect(codes(v)).toContain('sent-assets:interpretation')
    expect(codes(v)).not.toContain('gas-only:interpretation')
  })
  test('another sender and a rising balance: received. Nothing says who or why', () => {
    const v = interpretSui(tx({ sender: OTHER, commands: [{ kind: 'TransferObjects', call: null }], balanceChanges: [{ owner: ME, coinType: USDC, amount: '9930' }, { owner: OTHER, coinType: USDC, amount: '-9930' }] }), ME, { [USDC]: { decimals: 6, symbol: 'USDC' } })
    expect(v.role).toBe('affected')
    expect(codes(v)).toContain('received-assets:interpretation')
    expect(v.balanceChanges).toHaveLength(1) // only this address's own entries
    expect(v.balanceChanges[0]).toMatchObject({ decimals: 6, symbol: 'USDC' })
    expect(JSON.stringify(v)).not.toContain(OTHER.slice(2, 12) + '"amount') // the other party's balance is not copied in
  })
  test('one coin falling and another rising in one transaction is only a hypothesis of an exchange', () => {
    const v = interpretSui(tx({ balanceChanges: [{ owner: ME, coinType: SUI_COIN, amount: String(-5_000_000_000 - 109432) }, { owner: ME, coinType: USDC, amount: '9930000' }] }), ME)
    expect(codes(v)).toContain('possible-exchange:hypothesis')
    expect(codes(v)).not.toContain('sent-assets:interpretation')
  })
  test('system transactions have no sender and are not attributed to an address', () => {
    const v = interpretSui(tx({ sender: null, kind: 'ConsensusCommitPrologueTransaction', commands: [], gas: null, balanceChanges: [] }), ME)
    expect(v.role).toBe('system')
    expect(codes(v)).toEqual(['system:fact'])
  })
  test('a failed transaction keeps its reading and adds the failure as reported, without a cause', () => {
    const message = "Error in 2nd command, from '0xcaf6ba059d539a97646d47f0b9ddf843e138d215e2a12ca1f4585d386f7aec3a::big_vector::leaf_remove' (instruction 35), abort code: 5"
    const v = interpretSui(tx({ status: 'failed', errorMessage: message }), ME)
    expect(codes(v)).toContain('failed:fact')
    expect(codes(v)).toContain('gas-only:interpretation')
    expect(v.failure?.abortCode).toBe('5')
    expect(v.failure?.location?.endsWith('::big_vector::leaf_remove')).toBe(true)
  })
  test('a list cut by the service is never read as complete: no movement is concluded and the view says so', () => {
    const v = interpretSui(tx({ balanceChangesTruncated: true }), ME)
    expect(v.incomplete).toBe(true)
    expect(codes(v).some((c) => /^(gas-only|sent-assets|received-assets|possible-exchange|no-balance-change|affected):/.test(c))).toBe(false)
    expect(codes(v)).toContain('contract-call:fact')
  })
  test('an address that appears without a balance change is only "affected"', () => {
    const v = interpretSui(tx({ sender: OTHER, balanceChanges: [{ owner: OTHER, coinType: SUI_COIN, amount: '-100' }] }), ME)
    expect(codes(v)).toContain('affected:fact')
    expect(v.balanceChanges).toEqual([])
  })
  test('names and decimals are not invented: an unknown coin keeps raw units and no symbol', () => {
    const v = interpretSui(tx({ sender: OTHER, balanceChanges: [{ owner: ME, coinType: USDC, amount: '5' }] }), ME)
    expect(v.balanceChanges[0]).toMatchObject({ decimals: null, symbol: null })
  })
  test('malformed amounts are ignored, not guessed', () => {
    const v = interpretSui(tx({ balanceChanges: [{ owner: ME, coinType: SUI_COIN, amount: 'abc' }] }), ME)
    expect(codes(v)).not.toContain('sent-assets:interpretation')
  })
})

describe('[fixture] the Sui reader turns the service answer into native readings', () => {
  const node = (digest: string, sender: string | null, changes: unknown[], extra: Record<string, unknown> = {}) => ({
    digest, sender: sender ? { address: sender } : null,
    kind: { __typename: 'ProgrammableTransaction', commands: { pageInfo: { hasNextPage: false }, nodes: [{ __typename: 'MoveCallCommand', function: { name: 'swap', module: { name: 'pool', package: { address: '0x' + 'ab'.repeat(32) } } } }] } },
    effects: { status: 'SUCCESS', timestamp: '2026-12-19T15:19:17.225Z', checkpoint: { sequenceNumber: 357698136 }, executionError: null, gasEffects: { gasSummary: { computationCost: 107000, storageCost: 24320000, storageRebate: 24317568 } }, balanceChanges: { pageInfo: { hasNextPage: false }, nodes: changes } },
    ...extra,
  })
  const page = (nodes: unknown[]): Route => ({ match: (_u, b) => JSON.stringify(b).includes('transactions(last'), reply: { data: { address: { transactions: { pageInfo: { hasPreviousPage: false, startCursor: null }, nodes } } } } })
  const net = networkByKey('sui') as NetworkDef

  test('each item keeps its digest, role, fee and calls; coin names are asked once and cached', async () => {
    const f = fakeFetch([
      page([node('G4GbLbGqXcwtAg1BJhnfLbpo5BNmEMcPxqs4iytio6AC', ME, [{ owner: { address: ME }, coinType: { repr: SUI_COIN }, amount: '-109432' }, { owner: { address: ME }, coinType: { repr: USDC }, amount: '9930' }])]),
      { match: (_u, b) => JSON.stringify(b).includes('coinMetadata'), reply: { data: { c0: { decimals: 6, symbol: 'USDC' } } } },
    ])
    const reader = createSuiReader(net, { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT })
    const out = await reader.activity?.(ME, null)
    const item = out?.items[0]
    expect(item?.id).toBe('G4GbLbGqXcwtAg1BJhnfLbpo5BNmEMcPxqs4iytio6AC')
    expect(item?.sui?.balanceChanges.find((c) => c.coinType === USDC)).toMatchObject({ decimals: 6, symbol: 'USDC' })
    expect(item?.sui?.calls[0]).toMatchObject({ module: 'pool', function: 'swap' })
    expect(f.calls.every((c) => c.url.hostname === 'graphql.mainnet.sui.io')).toBe(true)
    expect(f.calls.filter((c) => JSON.stringify(c.body).includes('coinMetadata'))).toHaveLength(1)
    await reader.activity?.(ME, null)
    expect(f.calls.filter((c) => JSON.stringify(c.body).includes('coinMetadata'))).toHaveLength(1) // cached
  })
  test('if the coin names cannot be read the activity still loads, in raw units', async () => {
    const other = '0x' + 'dd'.repeat(32)
    const f = fakeFetch([
      page([node('EvgGnygypx2fWa8JHeaMQtKvCJNgmTDY9MD5EaPoyWcA', OTHER, [{ owner: { address: other }, coinType: { repr: '0xaaaa::coin::ZED' }, amount: '5' }])]),
      { match: (_u, b) => JSON.stringify(b).includes('coinMetadata'), reply: { errors: [{ message: 'x' }] } },
    ])
    const out = await createSuiReader(net, { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT }).activity?.(other, null)
    expect(out?.items).toHaveLength(1)
    expect(out?.items[0]?.sui?.balanceChanges[0]).toMatchObject({ decimals: null, symbol: null })
  })
  test('a coin type that is not a plain Move type never reaches a query', async () => {
    const f = fakeFetch([page([node('EvgGnygypx2fWa8JHeaMQtKvCJNgmTDY9MD5EaPoyWcA', ME, [{ owner: { address: ME }, coinType: { repr: '0x1::a::B") { x } evil: coinMetadata(coinType: "0x2::c::D' }, amount: '5' }])])])
    const out = await createSuiReader(net, { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT }).activity?.(ME, null)
    expect(out?.items[0]?.sui?.balanceChanges).toEqual([])
    expect(f.calls.some((c) => JSON.stringify(c.body).includes('evil'))).toBe(false)
  })
  test('system transactions come back without a sender and are labelled as such', async () => {
    const sys = { ...node('EvgGnygypx2fWa8JHeaMQtKvCJNgmTDY9MD5EaPoyWcA', null, []), kind: { __typename: 'ConsensusCommitPrologueTransaction' } }
    const f = fakeFetch([page([sys])])
    const out = await createSuiReader(net, { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT }).activity?.(ME, null)
    expect(out?.items[0]?.from).toBeNull()
    expect(out?.items[0]?.sui?.readings.map((r) => r.code)).toEqual(['system'])
  })
})

describe('[fixture] the screen shows what each reading rests on', () => {
  const render = (v: ReturnType<typeof interpretSui>) => renderToString(<I18nProvider><SuiReading view={v} /></I18nProvider>).replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
  test('fact, interpretation and hypothesis are named in words; amounts keep their sign and unit; names are disclaimed', () => {
    const t = render(interpretSui(tx({ balanceChanges: [{ owner: ME, coinType: SUI_COIN, amount: String(-5_000_000_000 - 109432) }, { owner: ME, coinType: USDC, amount: '9930000' }] }), ME, { [USDC]: { decimals: 6, symbol: 'USDC' } }))
    expect(t).toContain('Hypothesis')
    expect(t).toContain('Possibly an exchange')
    expect(t).toContain('Fact')
    expect(t).toContain('−5.000109 SUI')
    expect(t).toContain('+9.93 USDC')
    expect(t).toContain('Coin symbols are chosen by whoever created the coin')
    expect(t).toContain('Names are chosen by whoever published the package')
    expect(t).toContain('Network fee')
  })
  test('a coin without known decimals is shown in raw units; a failure says the records do not say why', () => {
    const t = render(interpretSui(tx({ sender: OTHER, status: 'failed', errorMessage: 'abort code: 9', balanceChanges: [{ owner: ME, coinType: USDC, amount: '5' }] }), ME))
    expect(t).toContain('+5 (raw units)')
    expect(t).toContain('abort code 9')
    expect(t).toContain('The records do not say why')
    expect(t).not.toMatch(/swap|fraud|attack|scam/i)
  })
})
