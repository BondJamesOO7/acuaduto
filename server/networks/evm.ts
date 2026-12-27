
import { EngineError } from '../engine/errors.js'
import { explorerLink, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeAmount, NativeToken, TokensPage } from '../../src/shared/networkData.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, iso, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'
import type { TokenSecurityNetwork, TokenSecurityRpc } from '../token-security/types.js'
import { CURATED_TOKENS, balanceOfCall } from './curated.js'

/** Fixed endpoints of the public JSON-RPC services (no key). Chosen by the code, never by a request. */
const RPC: Record<string, string> = {
  base: 'https://mainnet.base.org',
  ethereum: 'https://ethereum-rpc.publicnode.com',
  'ethereum-sepolia': 'https://ethereum-sepolia-rpc.publicnode.com',
  avalanche: 'https://api.avax.network/ext/bc/C/rpc',
  bnb: 'https://bsc-dataseed.binance.org',
  hyperevm: 'https://rpc.hyperliquid.xyz/evm',
  arbitrum: 'https://arb1.arbitrum.io/rpc',
  polygon: 'https://polygon-bor-rpc.publicnode.com',
  arc: 'https://rpc.mainnet.arc.io',
  'arc-testnet': 'https://rpc.testnet.arc.io',
  'robinhood-chain': 'https://rpc.mainnet.chain.robinhood.com',
}

/** Fixed Alchemy hosts. API keys are supplied by the server environment, never by a request. */
const ALCHEMY_HOSTS: Record<string, string> = {
  base: 'base-mainnet.g.alchemy.com',
  ethereum: 'eth-mainnet.g.alchemy.com',
  bnb: 'bnb-mainnet.g.alchemy.com',
}

/** Ethereum mainnet moved to Routescan: eth.blockscout.com began answering server requests with a bot challenge (verified 2026-12-23). */
const BLOCKSCOUT: Record<string, string> = {
  'ethereum-sepolia': 'eth-sepolia.blockscout.com',
  arbitrum: 'arbitrum.blockscout.com',
  polygon: 'polygon.blockscout.com',
  arc: 'explorer.arc.io',
  'arc-testnet': 'explorer.testnet.arc.io',
  'robinhood-chain': 'robinhoodchain.blockscout.com',
}
/** Networks whose token list comes from the curated contracts, with only the history taken from the indexer. */
const HISTORY_ONLY = new Set(['arbitrum', 'polygon'])
/** On Arc the ERC-20 at this address is the SAME funds as the native balance (6 decimals against 18). It is never listed as a token. */
const NATIVE_ALIAS: Record<string, string> = { arc: '0x3600000000000000000000000000000000000000', 'arc-testnet': '0x3600000000000000000000000000000000000000' }
const ROUTESCAN_HOST = 'api.routescan.io'
export const PAGE = 25

export const rpcHosts = (): string[] => [...new Set(Object.values(RPC).map((u) => new URL(u).hostname))]

/**
 * Creates a read-only RPC adapter for the independent token inspection engine.
 * It reuses the same fixed public endpoints and Caller infrastructure as the EVM reader.
 * The token security runtime permits Base, Ethereum, Arbitrum and Polygon mainnet.
 */
export function createTokenSecurityRpc(
  network: TokenSecurityNetwork,
  deps: ReaderDeps,
): TokenSecurityRpc {
  const rpcUrl = RPC[network]

  if (!rpcUrl) throw new Error(`No EVM RPC source is defined for ${network}`)

  const rpc = new Caller(rpcHosts(), deps, { concurrency: 3 })

  return {
    async request(method: string, params: unknown[]): Promise<unknown> {
      const out = await rpc.call(new URL(rpcUrl), {
        jsonrpc: '2.0',
        id: 1,
        method,
        params,
      })

      // The analyzer treats a revert as "this method is not there", not as a failed source.
      if (isRecord(out) && isRecord(out.error) && /revert/i.test(String(out.error.message))) throw new Error('execution reverted')
      if (!isRecord(out) || out.error !== undefined) throw bad()

      return out.result
    },
  }
}

/** The EVM reader of a network that is not Base Sepolia (that one has its own, richer engine). */
export function createEvmReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  const rpcUrl = RPC[net.key]
  if (!rpcUrl || net.chainId === undefined) throw new Error(`No EVM source is defined for ${net.key}`)
  const rpc = new Caller(rpcHosts(), deps, { concurrency: 3 })
  const blockscoutHost = BLOCKSCOUT[net.key]
  const blockscout = blockscoutHost ? new Caller([blockscoutHost], deps, { concurrency: 2 }) : null
  const routescan = net.sources.includes('routescan') ? new Caller([ROUTESCAN_HOST], deps, { concurrency: 1, minGapMs: 550 }) : null

  const alchemyHost = ALCHEMY_HOSTS[net.key]
  const alchemyKey = deps.alchemyApiKeys?.[net.key as 'base' | 'ethereum' | 'bnb']
  const alchemy = alchemyHost && alchemyKey ? new Caller([alchemyHost], deps, { concurrency: 3 }) : null
  const alchemyUrl = alchemy && alchemyKey ? new URL(`https://${alchemyHost}/v2/${encodeURIComponent(alchemyKey)}`) : null

  let chainChecked = false

  async function call(method: string, params: unknown[]): Promise<unknown> {
    const out = await rpc.call(new URL(rpcUrl), { jsonrpc: '2.0', id: 1, method, params })
    if (!isRecord(out) || out.error !== undefined) throw bad()
    return out.result
  }

  async function balance(address: string): Promise<NativeAmount> {
    // The first time, make sure the endpoint really is this network. A wrong endpoint must not answer for another chain.
    if (!chainChecked) {
      const id = await call('eth_chainId', [])
      if (typeof id !== 'string' || Number(id) !== net.chainId) throw bad()
      chainChecked = true
    }
    const hex = await call('eth_getBalance', [address, 'latest'])
    if (typeof hex !== 'string' || !/^0x[0-9a-fA-F]{1,64}$/.test(hex)) throw bad()
    return amount(BigInt(hex).toString(), net.decimals, net.symbol)
  }

  const link = (id: string, kind: 'address' | 'tx') => explorerLink(net, kind, id)
  const bsUrl = (host: string, path: string, params: Record<string, string | number | null>) => {
    const url = new URL(`https://${host}/api/v2${path}`)
    for (const [k, v] of Object.entries(params)) if (v !== null) url.searchParams.set(k, String(v))
    return url
  }

  async function blockscoutTokens(address: string, cursor: string | null): Promise<TokensPage> {
    if (!blockscout || !blockscoutHost) throw new EngineError('provider_disabled')
    const out = await blockscout.call(bsUrl(blockscoutHost, `/addresses/${address}/tokens`, { type: 'ERC-20', ...(cursor ? decodeCursor(cursor) : {}) }))
    if (!isRecord(out) || !Array.isArray(out.items)) throw bad()
    const items: NativeToken[] = []
    for (const row of out.items) {
      if (!isRecord(row) || !isRecord(row.token)) continue
      const id = str(row.token.address_hash) ?? str(row.token.address)
      const raw = rawAmount(row.value)
      if (!id || raw === null || id.toLowerCase() === NATIVE_ALIAS[net.key]) continue
      items.push({ id, symbol: str(row.token.symbol), name: str(row.token.name), raw, decimals: integer(row.token.decimals), explorerUrl: link(id, 'address') })
    }
    return { items, nextCursor: isRecord(out.next_page_params) ? encodeCursor(out.next_page_params as Record<string, string | number | null>) : null }
  }

  /** Reads ERC-20 balances from Alchemy and enriches them with contract metadata. */
  async function alchemyTokens(address: string, cursor: string | null): Promise<TokensPage> {
    if (!alchemy || !alchemyUrl) throw new EngineError('provider_disabled')

    const pageKey = cursor ? str(decodeCursor(cursor).next) : null
    if (cursor && !pageKey) throw new EngineError('invalid_parameter')

    const out = await alchemy.call(alchemyUrl, {
      jsonrpc: '2.0',
      id: 1,
      method: 'alchemy_getTokenBalances',
      params: [address, 'erc20', { maxCount: PAGE, ...(pageKey ? { pageKey } : {}) }],
    })

    if (!isRecord(out) || out.error !== undefined || !isRecord(out.result) || !Array.isArray(out.result.tokenBalances)) throw bad()

    const candidates: { id: string; raw: string }[] = []

    for (const row of out.result.tokenBalances) {
      if (!isRecord(row)) continue

      const id = str(row.contractAddress)
      const hex = str(row.tokenBalance)

      if (!id || !/^0x[0-9a-fA-F]{40}$/.test(id) || !hex || !/^0x[0-9a-fA-F]{1,64}$/.test(hex)) continue
      if (id.toLowerCase() === NATIVE_ALIAS[net.key]) continue

      const raw = BigInt(hex).toString()
      if (raw === '0') continue

      candidates.push({ id, raw })
    }

    const items = await Promise.all(candidates.map(async (token): Promise<NativeToken> => {
      let symbol: string | null = null
      let name: string | null = null
      let decimals: number | null = null

      try {
        const metadata = await alchemy.call(alchemyUrl, {
          jsonrpc: '2.0',
          id: 1,
          method: 'alchemy_getTokenMetadata',
          params: [token.id],
        })

        if (isRecord(metadata) && metadata.error === undefined && isRecord(metadata.result)) {
          symbol = str(metadata.result.symbol)
          name = str(metadata.result.name)
          decimals = integer(metadata.result.decimals)
        }
      } catch {
        // A metadata failure must not discard a valid token balance.
      }

      return {
        id: token.id,
        symbol,
        name,
        raw: token.raw,
        decimals,
        explorerUrl: link(token.id, 'address'),
      }
    }))

    const nextPageKey = str(out.result.pageKey)
    return {
      items,
      nextCursor: nextPageKey ? encodeCursor({ next: nextPageKey }) : null,
    }
  }

  async function blockscoutActivity(address: string, cursor: string | null): Promise<ActivityPage> {
    if (!blockscout || !blockscoutHost) throw new EngineError('provider_disabled')
    const out = await blockscout.call(bsUrl(blockscoutHost, `/addresses/${address}/transactions`, cursor ? decodeCursor(cursor) : {}))
    if (!isRecord(out) || !Array.isArray(out.items)) throw bad()
    const items: NativeActivity[] = []
    for (const row of out.items) {
      if (!isRecord(row)) continue
      const hash = str(row.hash)
      if (!hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) continue
      const status = row.status === 'ok' ? 'success' : row.status === 'error' ? 'failed' : 'unknown'
      const value = rawAmount(row.value)
      const block = integer(row.block_number)
      items.push({
        family: 'evm',
        id: hash,
        kind: 'transaction',
        timestamp: str(row.timestamp),
        status,
        from: isRecord(row.from) ? str(row.from.hash) : null,
        to: isRecord(row.to) ? str(row.to.hash) : null,
        value: value === null ? null : amount(value, net.decimals, net.symbol),
        method: str(row.method),
        position: block === null ? null : { label: 'block', value: block },
        explorerUrl: link(hash, 'tx'),
      })
    }
    return { items, nextCursor: isRecord(out.next_page_params) ? encodeCursor(out.next_page_params as Record<string, string | number | null>) : null, coverage: 'Transactions of the address, newest first, from a public indexer. Token transfers are not listed here.' }
  }

  const routescanUrl = (path: string, params: Record<string, string | number>) => {
    const url = new URL(`https://${ROUTESCAN_HOST}/v2/network/mainnet/evm/${net.chainId}${path}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))
    return url
  }

  async function routescanActivity(address: string, cursor: string | null): Promise<ActivityPage> {
    if (!routescan) throw new EngineError('provider_disabled')
    const page = cursor ? Number(decodeCursor(cursor).page) : 1
    if (!Number.isInteger(page) || page < 1 || page > 1000) throw new EngineError('invalid_parameter')
    const out = await routescan.call(routescanUrl('/etherscan/api', { module: 'account', action: 'txlist', address, page, offset: PAGE, sort: 'desc' }))
    if (!isRecord(out)) throw bad()
    // The Etherscan format answers "No transactions found" with status 0 and an empty result.
    if (out.status === '0' && Array.isArray(out.result) && out.result.length === 0) return { items: [], nextCursor: null, coverage: 'Transactions of the address, newest first, from a public indexer.' }
    if (out.status !== '1' || !Array.isArray(out.result)) throw bad()
    const items: NativeActivity[] = []
    for (const row of out.result) {
      if (!isRecord(row)) continue
      const hash = str(row.hash)
      if (!hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) continue
      const value = rawAmount(row.value)
      const block = integer(row.blockNumber)
      const fn = str(row.functionName)
      items.push({
        family: 'evm',
        id: hash,
        kind: 'transaction',
        timestamp: iso(integer(row.timeStamp)),
        status: row.isError === '0' ? 'success' : row.isError === '1' ? 'failed' : 'unknown',
        from: str(row.from),
        to: str(row.to) || null,
        value: value === null ? null : amount(value, net.decimals, net.symbol),
        method: fn ? fn.split('(')[0] : null,
        position: block === null ? null : { label: 'block', value: block },
        explorerUrl: link(hash, 'tx'),
      })
    }
    return { items, nextCursor: items.length === PAGE ? encodeCursor({ page: page + 1 }) : null, coverage: 'Transactions of the address, newest first, from a public indexer. Token transfers are not listed here.' }
  }

  async function routescanTokens(address: string, cursor: string | null): Promise<TokensPage> {
    if (!routescan) throw new EngineError('provider_disabled')
    const next = cursor ? str(decodeCursor(cursor).next) : null
    const out = await routescan.call(routescanUrl(`/address/${address}/erc20-holdings`, { limit: PAGE, ...(next ? { next } : {}) }))
    if (!isRecord(out) || !Array.isArray(out.items)) throw bad()
    const items: NativeToken[] = []
    for (const row of out.items) {
      if (!isRecord(row)) continue
      const id = str(row.tokenAddress)
      const raw = rawAmount(row.tokenQuantity)
      if (!id || raw === null) continue
      items.push({ id, symbol: str(row.tokenSymbol), name: str(row.tokenName), raw, decimals: integer(row.tokenDecimals), explorerUrl: link(id, 'address') })
    }
    const token = isRecord(out.link) ? str(out.link.nextToken) : null
    return { items, nextCursor: token ? encodeCursor({ next: token }) : null }
  }

  /** Networks with no keyless token list: only the well-known contracts of the curated list are asked for, in one batch. */
  async function curatedTokens(address: string): Promise<TokensPage> {
    const list = CURATED_TOKENS[net.key] ?? []
    const out = await rpc.call(new URL(rpcUrl), list.map((t, i) => ({ jsonrpc: '2.0', id: i, method: 'eth_call', params: [{ to: t.address, data: balanceOfCall(address) }, 'latest'] })))
    if (!Array.isArray(out)) throw bad()
    const items: NativeToken[] = []
    for (const r of out) {
      if (!isRecord(r) || typeof r.id !== 'number') continue
      const token = list[r.id]
      // A failed call for one token is skipped here and not reported as zero: the whole list failing is the error.
      if (!token || typeof r.result !== 'string' || !/^0x[0-9a-fA-F]{1,64}$/.test(r.result)) continue
      const raw = BigInt(r.result).toString()
      if (raw !== '0') items.push({ id: token.address, symbol: token.symbol, name: token.name, raw, decimals: token.decimals, explorerUrl: link(token.address, 'address') })
    }
    if (list.length > 0 && out.every((r) => !isRecord(r) || typeof r.result !== 'string')) throw bad()
    return { items, nextCursor: null }
  }

  return {
    balance,
    tokens: alchemy ? alchemyTokens : blockscout && !HISTORY_ONLY.has(net.key) ? blockscoutTokens : routescan ? routescanTokens : CURATED_TOKENS[net.key] ? curatedTokens : undefined,
    activity: blockscout ? blockscoutActivity : routescan ? routescanActivity : undefined,
  }
}
