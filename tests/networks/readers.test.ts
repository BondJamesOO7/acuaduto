import { describe, expect, test } from 'bun:test'
import { EngineError } from '../../server/engine/errors'
import { createCardanoReader } from '../../server/networks/cardano'
import { createEvmReader } from '../../server/networks/evm'
import { createSolanaReader } from '../../server/networks/solana'
import { createSuiReader } from '../../server/networks/sui'
import { networkByKey, type NetworkDef } from '../../src/shared/networks'
import { NO_WAIT, fakeFetch, method, rpcResult, type Route } from './fakes'

const net = (key: string) => networkByKey(key) as NetworkDef
const deps = (routes: Route[]) => {
  const f = fakeFetch(routes)
  return { f, deps: { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT } }
}
const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p
    return 'no error'
  } catch (e) {
    return e instanceof EngineError ? e.code : `other:${String(e)}`
  }
}
const H = '0x' + 'ab'.repeat(32)
const EVM = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'

describe('[fixture] EVM: balances are exact and the endpoint must be the right chain', () => {
  const rpc = (chainId: string, balance: string): Route[] => [
    { match: method('eth_chainId'), reply: rpcResult(chainId) },
    { match: method('eth_getBalance'), reply: rpcResult(balance) },
  ]
  test('a balance above 2^53 keeps every digit, in the network\'s own unit', async () => {
    const { deps: d } = deps(rpc('0x1', '0x52e2417b0f16f1a2d4a8'))
    const b = await createEvmReader(net('ethereum'), d).balance(EVM)
    expect(b).toEqual({ raw: BigInt('0x52e2417b0f16f1a2d4a8').toString(), decimals: 18, symbol: 'ETH' })
  })
  test('each network asks its own endpoint, with its own symbol', async () => {
    for (const [key, id, symbol] of [['base', '0x2105', 'ETH'], ['avalanche', '0xa86a', 'AVAX'], ['bnb', '0x38', 'BNB'], ['hyperevm', '0x3e7', 'HYPE']] as const) {
      const { f, deps: d } = deps(rpc(id, '0x1'))
      const b = await createEvmReader(net(key), d).balance(EVM)
      expect(b.symbol).toBe(symbol)
      expect(f.calls[0].url.hostname).toBe(new URL(f.calls[0].url).hostname)
    }
    const calls = new Set<string>()
    for (const key of ['base', 'ethereum', 'ethereum-sepolia', 'avalanche', 'bnb', 'hyperevm']) {
      const { f, deps: d } = deps(rpc('0x' + net(key).chainId?.toString(16), '0x0'))
      await createEvmReader(net(key), d).balance(EVM)
      calls.add(f.calls[0].url.hostname)
    }
    expect(calls.size).toBe(6)
  })
  test('an endpoint that answers for another chain is refused, not trusted', async () => {
    const { deps: d } = deps(rpc('0x38', '0x1'))
    expect(await code(createEvmReader(net('ethereum'), d).balance(EVM))).toBe('provider_bad_response')
  })
  test('a malformed balance or an RPC error is a failure, never zero', async () => {
    expect(await code(createEvmReader(net('ethereum'), deps([{ match: method('eth_chainId'), reply: rpcResult('0x1') }, { match: method('eth_getBalance'), reply: rpcResult('12') }]).deps).balance(EVM))).toBe('provider_bad_response')
    expect(await code(createEvmReader(net('ethereum'), deps([{ match: () => true, reply: { jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'x' } } }]).deps).balance(EVM))).toBe('provider_bad_response')
  })
})

describe('[fixture] EVM history from the indexers keeps native identities', () => {
  const tx = { hash: H, timestamp: '2026-12-01T10:00:00.000000Z', from: { hash: EVM }, to: { hash: '0x' + '22'.repeat(20) }, value: '1000000000000000000', status: 'ok', method: 'transfer', block_number: 123 }
  test('Blockscout: transactions with hash, status, method and block; a cursor for the next page', async () => {
    const { f, deps: d } = deps([{ match: (u) => u.pathname.endsWith('/transactions'), reply: { items: [tx, { ...tx, hash: 'junk' }, { ...tx, hash: '0x' + 'cd'.repeat(32), status: 'error', to: null }], next_page_params: { block_number: 5, index: 2 } } }])
    const page = await createEvmReader(net('ethereum-sepolia'), d).activity?.(EVM, null)
    expect(page?.items).toHaveLength(2) // the record without a real hash is dropped, not invented
    expect(page?.items[0]).toMatchObject({ family: 'evm', id: H, status: 'success', method: 'transfer', position: { label: 'block', value: 123 }, explorerUrl: `https://sepolia.etherscan.io/tx/${H}`, value: { raw: '1000000000000000000', decimals: 18, symbol: 'ETH' } })
    expect(page?.items[1]).toMatchObject({ status: 'failed', to: null })
    expect(page?.nextCursor).toBeTruthy()
    expect(f.calls[0].url.hostname).toBe('eth-sepolia.blockscout.com')
    // The cursor goes back to the source as the parameters it came from, and only those.
    await createEvmReader(net('ethereum-sepolia'), d).activity?.(EVM, page?.nextCursor ?? null)
    expect(f.calls[1].url.searchParams.get('block_number')).toBe('5')
    expect(f.calls[1].url.searchParams.get('index')).toBe('2')
  })
  test('Sepolia is read from its own host and carries its own explorer', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: { items: [tx], next_page_params: null } }])
    const page = await createEvmReader(net('ethereum-sepolia'), d).activity?.(EVM, null)
    expect(f.calls[0].url.hostname).toBe('eth-sepolia.blockscout.com')
    expect(page?.items[0].explorerUrl).toBe(`https://sepolia.etherscan.io/tx/${H}`)
    expect(page?.nextCursor).toBeNull()
  })
  test('Blockscout tokens: contract, symbol, exact amount; items without an address or amount are dropped', async () => {
    const { deps: d } = deps([{ match: () => true, reply: { items: [{ token: { address_hash: '0x' + '33'.repeat(20), symbol: 'USDC', name: 'USD Coin', decimals: '6' }, value: '123456789012345678901234567890' }, { token: { symbol: 'X' }, value: '1' }, { token: { address_hash: '0x' + '44'.repeat(20) }, value: 'not a number' }], next_page_params: null } }])
    const page = await createEvmReader(net('ethereum-sepolia'), d).tokens?.(EVM, null)
    expect(page?.items).toEqual([{ id: '0x' + '33'.repeat(20), symbol: 'USDC', name: 'USD Coin', raw: '123456789012345678901234567890', decimals: 6, explorerUrl: 'https://sepolia.etherscan.io/address/0x' + '33'.repeat(20) }])
  })
  test('Avalanche (Routescan): paged by number, an empty history is a real empty list, a bad answer is a failure', async () => {
    const row = { hash: H, timeStamp: '1797585167', from: EVM, to: '0x' + '55'.repeat(20), value: '5', isError: '0', blockNumber: '99', functionName: 'swap(uint256 a)' }
    const full = Array.from({ length: 25 }, (_, i) => ({ ...row, hash: '0x' + i.toString(16).padStart(64, '0') }))
    const { f, deps: d } = deps([{ match: (u) => u.searchParams.get('page') === '2', reply: { status: '0', message: 'No transactions found', result: [] } }, { match: () => true, reply: { status: '1', message: 'OK', result: full } }])
    const reader = createEvmReader(net('avalanche'), d)
    const p1 = await reader.activity?.(EVM, null)
    expect(p1?.items).toHaveLength(25)
    expect(p1?.items[0]).toMatchObject({ method: 'swap', status: 'success', timestamp: new Date(1797585167 * 1000).toISOString() })
    expect(p1?.nextCursor).toBeTruthy()
    const p2 = await reader.activity?.(EVM, p1?.nextCursor ?? null)
    expect(p2).toMatchObject({ items: [], nextCursor: null })
    expect(f.calls.every((c) => c.url.hostname === 'api.routescan.io' && c.url.pathname.includes('/evm/43114/'))).toBe(true)
    expect(await code((createEvmReader(net('avalanche'), deps([{ match: () => true, reply: { status: '0', message: 'NOTOK', result: 'Max rate limit reached' } }]).deps).activity as (a: string, c: null) => Promise<unknown>)(EVM, null))).toBe('provider_bad_response')
  })
  test('networks with no indexer have no history; they check only the well-known tokens, one batch, and never report a failed call as zero', async () => {
    for (const key of ['base', 'bnb', 'hyperevm']) {
      const r = createEvmReader(net(key), { timeoutMs: 1000 })
      const offered = Object.entries(r).filter(([, v]) => v !== undefined).map(([k]) => k)
      expect(offered).toEqual(['balance', 'tokens'])
    }
    const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
    const { f, deps: d } = deps([{ match: (_u, b) => Array.isArray(b), reply: (_u: URL, b: unknown) => (b as Array<{ id: number; params: [{ to: string }] }>).map((r) => ({ jsonrpc: '2.0', id: r.id, result: r.params[0].to.toLowerCase() === usdc.toLowerCase() ? '0x57bf0df' : '0x0' })) }])
    const page = await (createEvmReader(net('base'), d).tokens as (a: string, c: null) => Promise<{ items: Array<{ id: string; symbol: string | null; name: string | null; raw: string; decimals: number | null }> }>)(EVM, null)
    expect(page.items.map((i) => `${i.id}|${i.symbol}|${i.raw}|${i.decimals}`)).toEqual([`${usdc}|USDC|92008671|6`])
    expect(f.calls).toHaveLength(1)
    const failing = deps([{ match: () => true, reply: {}, status: 500 }])
    expect(await code((createEvmReader(net('base'), failing.deps).tokens as (a: string, c: null) => Promise<unknown>)(EVM, null))).not.toBe('no error')
  })
})

describe('[fixture] the sources fail in ways that are named, never as an empty answer', () => {
  const failing = (status: number, headers: Record<string, string> = {}): Route[] => [{ match: () => true, reply: {}, status, headers }]
  test('rate limit, blocked, timeout and bad responses map to their own codes', async () => {
    expect(await code(createEvmReader(net('ethereum-sepolia'), deps(failing(429, { 'retry-after': '120' })).deps).activity?.(EVM, null) as Promise<unknown>)).toBe('provider_rate_limited')
    expect(await code(createEvmReader(net('ethereum-sepolia'), deps(failing(403)).deps).activity?.(EVM, null) as Promise<unknown>)).toBe('provider_blocked')
    expect(await code(createEvmReader(net('ethereum-sepolia'), deps(failing(504)).deps).activity?.(EVM, null) as Promise<unknown>)).toBe('provider_timeout')
    expect(await code(createEvmReader(net('ethereum-sepolia'), deps(failing(500)).deps).activity?.(EVM, null) as Promise<unknown>)).toBe('provider_unavailable')
    expect(await code(createEvmReader(net('ethereum-sepolia'), deps([{ match: () => true, reply: { unexpected: true } }]).deps).activity?.(EVM, null) as Promise<unknown>)).toBe('provider_bad_response')
  })
  test('a hostile cursor is refused before any call is made', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: { items: [] } }])
    for (const bad of ['!!!', 'a'.repeat(700), Buffer.from('{"__proto__":1}').toString('base64url'), Buffer.from('{"url":"https://evil.example"}').toString('base64url'), Buffer.from('["x"]').toString('base64url')]) {
      expect([bad.slice(0, 12), await code(createEvmReader(net('ethereum-sepolia'), d).activity?.(EVM, bad) as Promise<unknown>)]).toEqual([bad.slice(0, 12), 'invalid_parameter'])
    }
    expect(f.calls).toHaveLength(0)
  })
  test('the server only ever calls the fixed hosts of the network, whatever the address or cursor says', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: { items: [], next_page_params: { a: 1 } } }])
    await createEvmReader(net('ethereum-sepolia'), d).activity?.(EVM, null)
    await createEvmReader(net('ethereum-sepolia'), d).tokens?.(EVM, null)
    for (const c of f.calls) expect(['eth-sepolia.blockscout.com']).toContain(c.url.hostname)
  })
})

describe('[fixture] Solana: accounts and signatures, in Solana\'s own terms', () => {
  const SOL = 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ'
  test('balance in lamports with 9 decimals, exact', async () => {
    const { deps: d } = deps([{ match: method('getBalance'), reply: rpcResult({ context: { slot: 1 }, value: 1218889813534 }) }])
    expect(await createSolanaReader(net('solana'), d).balance(SOL)).toEqual({ raw: '1218889813534', decimals: 9, symbol: 'SOL' })
  })
  test('signatures with slot, time and result; failure is failure; the cursor is the last signature', async () => {
    const full = Array.from({ length: 25 }, (_, i) => ({ signature: 'abcdefghijkmnopqrstuvwxyz'[i] + 'z'.repeat(87), slot: 400 + i, err: i === 1 ? { InstructionError: [0, 'x'] } : null, blockTime: 1797585167 + i, memo: null }))
    const { f, deps: d } = deps([{ match: method('getSignaturesForAddress'), reply: rpcResult(full) }])
    const page = await createSolanaReader(net('solana'), d).activity?.(SOL, null)
    expect(page?.items).toHaveLength(25)
    expect(page?.items[1].status).toBe('failed')
    expect(page?.items[0]).toMatchObject({ family: 'solana', status: 'success', position: { label: 'slot', value: 400 }, from: null, to: null, value: null, method: null })
    expect(page?.nextCursor).toBeTruthy()
    await createSolanaReader(net('solana'), d).activity?.(SOL, page?.nextCursor ?? null)
    expect((f.calls[1].body as { params: [string, { before: string }] }).params[1].before).toBe(page?.items[24]?.id ?? '')
  })
  test('token accounts from both token programs: mint and exact amount; zero balances are left out', async () => {
    const acct = (mint: string, amountText: string) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { amount: amountText, decimals: 6 } } } } } })
    const { deps: d } = deps([{ match: method('getTokenAccountsByOwner'), reply: (_u: URL, b: unknown) => rpcResult({ value: (b as { params: [string, { programId: string }] }).params[1].programId.startsWith('Tokenkeg') ? [acct(SOL, '123456789012345678'), acct(SOL, '0')] : [acct('11111111111111111111111111111111', '5')] }) }])
    const t = await createSolanaReader(net('solana'), d).tokens?.(SOL, null)
    expect(t?.items.map((x) => x.raw)).toEqual(['123456789012345678', '5'])
  })
  test('an RPC error is a failure', async () => {
    const { deps: d } = deps([{ match: () => true, reply: { jsonrpc: '2.0', id: 1, error: { code: -32005, message: 'rate limited' } } }])
    expect(await code(createSolanaReader(net('solana'), d).balance(SOL))).toBe('provider_bad_response')
  })
})

describe('[fixture] Sui through GraphQL, with checked values', () => {
  const SUI = '0xa7ed68e2130b8a169f1f608200be020104fb52c0ee83ef6787f747d322b9cf70'
  const D = 'HzFU636CtsSdLtbj7TMM7EhJXafe5QZnmVnVaGrQvHER'
  test('balance, coins and a newest-first page of digests with their checkpoint', async () => {
    const { f, deps: d } = deps([
      { match: (_u, b) => JSON.stringify(b).includes('totalBalance') && JSON.stringify(b).includes('balance(coinType'), reply: { data: { address: { balance: { totalBalance: '8571734852' } } } } },
      { match: (_u, b) => JSON.stringify(b).includes('balances(first'), reply: { data: { address: { balances: { nodes: [{ coinType: { repr: '0x0000000000000000000000000000000000000000000000000000000000000002::sui::SUI' }, totalBalance: '8571734852' }, { coinType: { repr: 'bad' }, totalBalance: '1' }] } } } } },
      { match: (_u, b) => JSON.stringify(b).includes('transactions(last'), reply: { data: { address: { transactions: { pageInfo: { hasPreviousPage: true, startCursor: 'AAABFCgBOgYQqbLTwhpKCAik1bGqARALAQCkakwVAAAAAAsAAAAAAAAA' }, nodes: [{ digest: D, sender: { address: SUI }, effects: { status: 'FAILURE', timestamp: '2026-12-18T14:39:24.929Z', checkpoint: { sequenceNumber: 347 } } }, { digest: 'EvgGnygypx2fWa8JHeaMQtKvCJNgmTDY9MD5EaPoyWcA', sender: null, effects: { status: 'SUCCESS', timestamp: '2026-12-19T00:00:00.000Z', checkpoint: { sequenceNumber: 348 } } }] } } } } },
    ])
    const reader = createSuiReader(net('sui'), d)
    expect(await reader.balance(SUI)).toEqual({ raw: '8571734852', decimals: 9, symbol: 'SUI' })
    const tokens = await reader.tokens?.(SUI, null)
    expect(tokens?.items).toHaveLength(1)
    expect(tokens?.items[0]).toMatchObject({ symbol: 'SUI', decimals: 9 })
    const page = await reader.activity?.(SUI, null)
    expect(page?.items.map((i) => i.status)).toEqual(['success', 'failed']) // newest first
    expect(page?.items[1]).toMatchObject({ family: 'sui', id: D, position: { label: 'checkpoint', value: 347 }, from: SUI })
    expect(page?.nextCursor).toBeTruthy()
    expect(f.calls.every((c) => c.url.hostname === 'graphql.mainnet.sui.io')).toBe(true)
  })
  test('a value that is not a plain address or cursor never reaches a query', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: { data: { address: {} } } }])
    const reader = createSuiReader(net('sui'), d)
    expect(await code(reader.balance('0x1" } } evil'))).toBe('invalid_address')
    expect(await code(reader.activity?.(SUI, Buffer.from('{"before":"x\\" evil"}').toString('base64url')) as Promise<unknown>)).toBe('invalid_parameter')
    expect(f.calls).toHaveLength(0)
  })
  test('GraphQL errors are failures', async () => {
    const { deps: d } = deps([{ match: () => true, reply: { data: null, errors: [{ message: 'x' }] } }])
    expect(await code(createSuiReader(net('sui'), d).balance(SUI))).toBe('provider_bad_response')
  })
})

describe('[fixture] Cardano: UTxO balances and transaction hashes, not EVM transfers', () => {
  const ADA = 'addr1qya5uyw03aqtumt37fwltcywdwgm6eyetsx2xv88e2azxqgnydhmxm3wvy52zd2r9zts467ddv450qknnnmztu0mrenqp0a56h'
  const policy = 'a'.repeat(56)
  test('lovelace and assets are summed across UTxOs, exactly; names are read only when they are plain text', async () => {
    const { deps: d } = deps([{ match: (u) => u.pathname.endsWith('/address_info'), reply: [{ balance: '33050629077', utxo_set: [{ asset_list: [{ policy_id: policy, asset_name: Buffer.from('MIN').toString('hex'), quantity: '9007199254740993', decimals: 6 }] }, { asset_list: [{ policy_id: policy, asset_name: Buffer.from('MIN').toString('hex'), quantity: '7', decimals: 6 }, { policy_id: 'short', asset_name: '', quantity: '1' }] }] }] }])
    const reader = createCardanoReader(net('cardano'), d)
    expect(await reader.balance(ADA)).toEqual({ raw: '33050629077', decimals: 6, symbol: 'ADA' })
    const t = await reader.tokens?.(ADA, null)
    expect(t?.items).toHaveLength(1)
    expect(t?.items[0]).toMatchObject({ symbol: 'MIN', raw: '9007199254741000', decimals: 6 })
  })
  test('an address the network has never seen reads as a zero balance (it is a valid address), not as an error', async () => {
    const { deps: d } = deps([{ match: () => true, reply: [] }])
    expect(await createCardanoReader(net('cardano'), d).balance(ADA)).toMatchObject({ raw: '0' })
  })
  test('transactions by hash with block height and time, a page of 25 and an offset cursor', async () => {
    const rows = Array.from({ length: 26 }, (_, i) => ({ tx_hash: i.toString(16).padStart(64, '0'), block_height: 14345282 - i, block_time: 1797604447 - i }))
    const { f, deps: d } = deps([{ match: () => true, reply: rows }])
    const reader = createCardanoReader(net('cardano'), d)
    const page = await reader.activity?.(ADA, null)
    expect(page?.items).toHaveLength(25)
    expect(page?.items[0]).toMatchObject({ family: 'cardano', position: { label: 'block height', value: 14345282 }, status: 'success', value: null })
    expect(page?.nextCursor).toBeTruthy()
    await reader.activity?.(ADA, page?.nextCursor ?? null)
    expect(f.calls[1].url.searchParams.get('offset')).toBe('25')
    expect(f.calls[1].url.searchParams.get('order')).toBe('block_height.desc')
    expect((f.calls[1].body as { _addresses: string[] })._addresses).toEqual([ADA])
  })
})
