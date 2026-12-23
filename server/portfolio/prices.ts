import { Caller, bad, isRecord, type ReaderDeps } from '../networks/common.js'
import type { PriceQuote, PricesResponse } from '../../src/shared/portfolioData.js'
import type { NetworkDef } from '../../src/shared/networks.js'
import { parseTonAccount, rawTon } from '../../src/shared/ton.js'
import { GAP_MS, TONAPI_HOST } from '../networks/ton.js'

const HOST = 'coins.llama.fi'

/** The CoinGecko id of the native asset of each network. Test networks have none: their assets have no market value. */
const NATIVE: Record<string, string> = {
  ethereum: 'ethereum',
  base: 'ethereum',
  avalanche: 'avalanche-2',
  bnb: 'binancecoin',
  hyperevm: 'hyperliquid',
  solana: 'solana',
  sui: 'sui',
  cardano: 'cardano',
  ton: 'the-open-network',
  tron: 'tron',
  near: 'near',
  arbitrum: 'ethereum',
  polygon: 'polygon-ecosystem-token',
  arc: 'usd-coin',
  'robinhood-chain': 'ethereum',
}
/** Token prefixes the price service uses, by network. */
const PREFIX: Record<string, string> = { ethereum: 'ethereum', base: 'base', avalanche: 'avax', bnb: 'bsc', hyperevm: 'hyperliquid', solana: 'solana', sui: 'sui', tron: 'tron', near: 'near', arbitrum: 'arbitrum', polygon: 'polygon' }
/** The few HyperCore assets that have a market price elsewhere. The rest of its spot tokens are not priced. */
const HYPERCORE: Record<string, string> = { 'hypercore:HYPE': 'coingecko:hyperliquid', 'hypercore:USDC': 'coingecko:usd-coin' }

const EVM_ID = /^0x[0-9a-fA-F]{40}$/
const SOLANA_ID = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const TRON_ID = /^T[1-9A-HJ-NP-Za-km-z]{33}$/
const NEAR_ID = /^[a-z0-9._-]{2,64}$/
const SUI_ID = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]{0,63}::[A-Za-z_][A-Za-z0-9_]{0,63}$/

/** The price service's key for an asset, or null when it cannot be priced. The id is checked here, so nothing odd goes into a URL. */
export function priceKey(net: NetworkDef, id: string): string | null {
  if (net.environment === 'testnet') return null
  if (id === 'native') return NATIVE[net.key] ? `coingecko:${NATIVE[net.key]}` : null
  if (id in HYPERCORE) return net.key === 'hyperevm' ? HYPERCORE[id] : null
  const prefix = PREFIX[net.key]
  if (!prefix) return null
  const ok = net.family === 'evm' ? EVM_ID.test(id) : net.family === 'solana' ? SOLANA_ID.test(id) : net.family === 'sui' ? SUI_ID.test(id) : net.family === 'tron' ? TRON_ID.test(id) : net.family === 'near' ? NEAR_ID.test(id) : false
  return ok ? `${prefix}:${id}` : null
}

export interface PriceServiceOptions {
  deps?: ReaderDeps
  now?: () => number
  ttlMs?: number
}

/**
 * Prices in US dollars from DefiLlama's public price API (no key). One request per network call, with the answers kept for a
 * minute. A quote the source does not have is reported missing, and a price with low confidence is passed on with that confidence
 * so the screen can leave it out of totals.
 */
export function createPriceService(options: PriceServiceOptions = {}) {
  const now = options.now ?? Date.now
  const ttl = options.ttlMs ?? 60_000
  const caller = new Caller([HOST], options.deps ?? { timeoutMs: 9000 }, { concurrency: 2 })
  const cache = new Map<string, { at: number; quote: PriceQuote | null }>()
  const tonapi = new Caller([TONAPI_HOST], options.deps ?? { timeoutMs: 9000 }, { concurrency: 1, minGapMs: (options.deps ?? { timeoutMs: 9000 }).paceMs ?? GAP_MS })

  async function read(net: NetworkDef, ids: string[]): Promise<PricesResponse> {
    const generatedAt = new Date(now()).toISOString()
    const base = { network: { key: net.key, scope: net.scope }, scopeKind: 'prices' as const, generatedAt, source: 'defillama-coins' as const }
    if (net.environment === 'testnet') return { ...base, quotes: {}, missing: [...ids], reason: 'test-network' }
    const quotes: Record<string, PriceQuote> = {}
    const missing: string[] = []
    const wanted: Array<{ id: string; key: string }> = []
    const tonTokens: string[] = []
    for (const id of ids) {
      // TON jettons are priced by TonAPI's own rates, by raw address; the native coin by DefiLlama like the others.
      if (net.family === 'ton' && id !== 'native') {
        const a = parseTonAccount(id)
        if (a) tonTokens.push(rawTon(a))
        else missing.push(id)
        continue
      }
      const key = priceKey(net, id)
      if (!key) {
        missing.push(id)
        continue
      }
      const hit = cache.get(key)
      if (hit && now() - hit.at < ttl) {
        if (hit.quote) quotes[id] = hit.quote
        else missing.push(id)
      } else wanted.push({ id, key })
    }
    if (wanted.length > 0) {
      const keys = [...new Set(wanted.map((w) => w.key))]
      const out = await caller.call(new URL(`https://${HOST}/prices/current/${keys.map(encodeURIComponent).join(',')}`))
      if (!isRecord(out) || !isRecord(out.coins)) throw bad()
      for (const { id, key } of wanted) {
        const row = out.coins[key]
        const usd = isRecord(row) && typeof row.price === 'number' && Number.isFinite(row.price) && row.price >= 0 ? row.price : null
        const quote: PriceQuote | null = usd === null || !isRecord(row) ? null : { usd, symbol: typeof row.symbol === 'string' ? row.symbol.slice(0, 24) : null, confidence: typeof row.confidence === 'number' ? row.confidence : null, at: typeof row.timestamp === 'number' ? row.timestamp : null }
        cache.set(key, { at: now(), quote })
        if (quote) quotes[id] = quote
        else missing.push(id)
      }
    }
    if (tonTokens.length > 0) {
      const list = [...new Set(tonTokens)].slice(0, 100)
      // A failure of this source leaves the jettons unpriced; it does not take the native price down with it.
      let rates: Record<string, unknown> | null = null
      try {
        const out = await tonapi.call(new URL(`https://${TONAPI_HOST}/v2/rates?tokens=${list.map(encodeURIComponent).join(',')}&currencies=usd`))
        rates = isRecord(out) && isRecord(out.rates) ? out.rates : null
      } catch {
        rates = null
      }
      if (!rates) missing.push(...tonTokens.map((t) => t))
      const table = rates ?? {}
      for (const id of rates ? ids : []) {
        const a = id === 'native' ? null : parseTonAccount(id)
        if (!a) continue
        const row = table[rawTon(a)]
        const usd = isRecord(row) && isRecord(row.prices) && typeof row.prices.USD === 'number' && Number.isFinite(row.prices.USD) && row.prices.USD > 0 ? row.prices.USD : null
        if (usd === null) missing.push(id)
        else quotes[id] = { usd, symbol: null, confidence: null, at: null, source: 'tonapi' }
      }
    }
    return { ...base, quotes, missing, reason: null }
  }
  return { read }
}
export type PriceService = ReturnType<typeof createPriceService>
