import { describe, expect, test } from 'bun:test'
import { createCardanoReader } from '../../server/networks/cardano'
import { explorerLink, familyOfAddress, isCardanoStake, networkByKey, parseCardanoAddress, parseNetworkAddress, type NetworkDef } from '../../src/shared/networks'
import { NO_WAIT, fakeFetch, type Route } from './fakes'

// FIXTURES: Koios-shaped answers. The addresses are real (a stake account seen on mainnet), the answers are written by hand.
const STAKE = 'stake1u8mt5gqclkq0swmvzx9lvq4jgwsnx9yh030yrxwqwllu0mq2m0l4n'
const ADDR = 'addr1qxl05r7h59tcxqdlrtr0ej8drp0pq4xfa0z53px0pkhs0y8khgsp3lvqlqakcyvt7cptysapxv2fwlz7gxvuqallclkqa6mnxy'
const net = networkByKey('cardano') as NetworkDef
const reader = (routes: Route[]) => {
  const f = fakeFetch(routes)
  return { f, r: createCardanoReader(net, { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT }) }
}

describe('Cardano addresses: payment and stake, each by its own rules', () => {
  test('a stake address is valid with its checksum and its prefix, and only on mainnet in lower case', () => {
    expect(parseCardanoAddress(STAKE)).toBe(STAKE)
    expect(isCardanoStake(STAKE)).toBe(true)
    expect(parseCardanoAddress(STAKE.slice(0, -1) + 'q')).toBeNull() // checksum
    expect(parseCardanoAddress(STAKE.toUpperCase())).toBeNull()
    expect(parseCardanoAddress('stake_test1uqehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gssrtvn')).toBeNull() // testnet
    expect(parseCardanoAddress(ADDR)).toBe(ADDR)
    expect(isCardanoStake(ADDR)).toBe(false)
  })
  test('the address family is read from the shape, and the stake address is Cardano, never EVM or Solana', () => {
    expect(familyOfAddress(STAKE)).toBe('cardano')
    expect(parseNetworkAddress(net, '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBeNull()
    expect(parseNetworkAddress(networkByKey('ethereum') as NetworkDef, STAKE)).toBeNull()
    expect(parseNetworkAddress(networkByKey('solana') as NetworkDef, STAKE)).toBeNull()
  })
  test('a stake address has its own explorer page', () => {
    expect(explorerLink(net, 'address', STAKE)).toBe(`https://cexplorer.io/stake/${STAKE}`)
    expect(explorerLink(net, 'address', ADDR)).toBe(`https://cexplorer.io/address/${ADDR}`)
  })
})

describe('[fixture] a stake address is read as the whole stake account', () => {
  test('balance is the UTxO total of the account; tokens are the account\'s assets; both from the account endpoints, never the address one', async () => {
    const { f, r } = reader([
      { match: (u) => u.pathname.endsWith('/account_info'), reply: [{ utxo: '201546699091', total_balance: '201602222356', rewards_available: '55523265' }] },
      { match: (u) => u.pathname.endsWith('/account_assets'), reply: [{ stake_address: STAKE, asset_list: [{ policy_id: 'a'.repeat(56), asset_name: '54455354', quantity: '12', decimals: 0 }] }] },
    ])
    expect(await r.balance(STAKE)).toMatchObject({ raw: '201546699091', symbol: 'ADA' })
    const t = await r.tokens?.(STAKE, null)
    expect(t?.items[0]).toMatchObject({ symbol: 'TEST', raw: '12', decimals: 0 })
    expect(f.calls.every((c) => !c.url.pathname.endsWith('/address_info'))).toBe(true)
  })
  test('transactions come from the account, with the stake address checked before it goes into the URL', async () => {
    const { f, r } = reader([{ match: (u) => u.pathname.endsWith('/account_txs'), reply: [{ tx_hash: 'b'.repeat(64), block_height: 10, block_time: 1797000000 }] }])
    const page = await r.activity?.(STAKE, null)
    expect(page?.items).toHaveLength(1)
    expect(f.calls[0]?.url.searchParams.get('_stake_address')).toBe(STAKE)
    expect(f.calls[0]?.url.hostname).toBe('api.koios.rest')
  })
  test('a payment address still uses the address endpoint', async () => {
    const { f, r } = reader([{ match: (u) => u.pathname.endsWith('/address_info'), reply: [{ balance: '27146649894', utxo_set: [] }] }])
    expect(await r.balance(ADDR)).toMatchObject({ raw: '27146649894' })
    expect(f.calls[0]?.url.pathname.endsWith('/address_info')).toBe(true)
  })
})
