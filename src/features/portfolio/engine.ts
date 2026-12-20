import { classOf, familyOf, type AssetClass } from './assetClasses'
import type { CoverageEntry, Holding, PriceBook, PriceStatus, Portfolio, Read, ReadState, SavedWallet, WalletNetworkInput } from './model'
import { explorerLink, networkByKey } from '@/shared/networks'
import type { Position } from '@/shared/portfolioData'

/** Quotes below this confidence are not counted in a total: the source itself is unsure of them. */
const MIN_CONFIDENCE = 0.8

const stateOf = <T,>(r: Read<T>, limited: ReadState | null = null): ReadState => (r.status === 'ok' ? (r.stale ? 'stale' : (limited ?? 'ok')) : r.status === 'error' ? 'error' : r.status === 'unsupported' ? 'unsupported' : 'skipped')

const toAmount = (raw: string, decimals: number | null): number | null => (decimals === null ? null : Number(raw) / 10 ** decimals)

/** How one holding is priced. A holding that cannot be priced says why and has no value: it is not zero. */
function price(networkKey: string, assetId: string, prices: PriceBook): { usd: number | null; status: PriceStatus; symbol: string | null } {
  const net = networkByKey(networkKey)
  if (net?.environment === 'testnet') return { usd: null, status: 'test-network', symbol: null }
  const book = prices[networkKey]
  if (!book || book.status === 'error') return { usd: null, status: 'price-failed', symbol: null }
  if (book.status === 'test-network') return { usd: null, status: 'test-network', symbol: null }
  const q = book.quotes[assetId]
  if (!q) return { usd: null, status: 'no-price', symbol: null }
  if (q.confidence !== null && q.confidence < MIN_CONFIDENCE) return { usd: null, status: 'low-confidence', symbol: null }
  return { usd: q.usd, status: 'priced', symbol: q.symbol }
}

interface Line {
  networkKey: string
  layer: Holding['layer']
  category: Holding['category']
  positionKind: Holding['positionKind']
  assetId: string
  symbol: string | null
  name: string | null
  decimals: number | null
  raw: string
  counted: boolean
  walletId: string
  explorerUrl: string | null
  details: Position['details']
}

/**
 * Puts everything that was read into one portfolio. Rules that keep the numbers honest:
 *  - one line per asset on one network and layer; the wallets that hold it are listed inside it;
 *  - staking and HyperCore balances are separate lines (a different place, a different state of the money), never merged into the liquid balance;
 *  - an amount that is already inside another line (Cardano delegation, staking rewards already credited) is shown but not counted;
 *  - test networks and assets without a trustworthy price have no value and are not in the total.
 */
export function consolidate(wallets: SavedWallet[], inputs: WalletNetworkInput[], prices: PriceBook, now = new Date(), times: { newest: string | null; oldest: string | null } = { newest: null, oldest: null }): Portfolio {
  const lines: Line[] = []
  const coverage: CoverageEntry[] = []
  const known = new Map(wallets.map((w) => [w.id, w]))

  for (const input of inputs) {
    if (!known.has(input.walletId)) continue
    const net = networkByKey(input.networkKey)
    if (!net) continue
    // Tokens that come from a short list (or a page that has more) make the read "limited": it is not the whole story.
    const tokensLimited: ReadState | null = input.tokens.status !== 'ok' ? null : input.tokens.data.more ? 'limited' : net.capabilities.tokens.source === 'rpc-public' ? 'known-list' : null
    const problems: CoverageEntry['problems'] = []
    for (const [section, r] of [['balance', input.balance], ['tokens', input.tokens], ['positions', input.positions]] as const) {
      if (r.status === 'error') problems.push({ section, code: r.code, keptAt: null })
      else if (r.status === 'ok' && r.stale) problems.push({ section, code: r.stale.code, keptAt: r.stale.at })
    }
    coverage.push({ walletId: input.walletId, networkKey: input.networkKey, balance: stateOf(input.balance), tokens: stateOf(input.tokens, tokensLimited), positions: stateOf(input.positions), problems })
    if (input.balance.status === 'ok') {
      lines.push({ networkKey: net.key, layer: 'native-chain', category: 'liquid', positionKind: null, assetId: 'native', symbol: net.symbol, name: net.symbol, decimals: input.balance.data.decimals, raw: input.balance.data.raw, counted: true, walletId: input.walletId, explorerUrl: explorerLink(net, 'address', known.get(input.walletId)?.address ?? ''), details: {} })
    }
    if (input.tokens.status === 'ok') {
      for (const t of input.tokens.data.items) lines.push({ networkKey: net.key, layer: 'native-chain', category: 'liquid', positionKind: null, assetId: t.id, symbol: t.symbol, name: t.name, decimals: t.decimals, raw: t.raw, counted: true, walletId: input.walletId, explorerUrl: t.explorerUrl, details: {} })
    }
    if (input.positions.status === 'ok') {
      for (const p of input.positions.data.positions) {
        lines.push({ networkKey: net.key, layer: p.layer, category: p.kind === 'spot' ? 'liquid' : 'staking', positionKind: p.kind === 'spot' ? null : p.kind, assetId: p.assetId, symbol: p.symbol, name: p.symbol, decimals: p.decimals, raw: p.raw, counted: p.counted, walletId: input.walletId, explorerUrl: null, details: p.details })
      }
    }
  }

  const merged = new Map<string, Holding>()
  for (const l of lines) {
    // A delegation to one validator and another are different lines; everything else merges across wallets.
    const sub = l.details.validator ?? l.details.pool ?? ''
    const key = `${l.networkKey}|${l.layer}|${l.category}|${l.assetId}|${l.positionKind ?? ''}|${sub}`
    const found = merged.get(key)
    if (found) {
      found.raw = (BigInt(found.raw) + BigInt(l.raw)).toString()
      const part = found.wallets.find((w) => w.walletId === l.walletId)
      if (part) part.raw = (BigInt(part.raw) + BigInt(l.raw)).toString()
      else found.wallets.push({ walletId: l.walletId, raw: l.raw })
      continue
    }
    merged.set(key, { key, networkKey: l.networkKey, layer: l.layer, category: l.category, positionKind: l.positionKind, assetId: l.assetId, symbol: l.symbol, symbolFromPrice: false, name: l.name, decimals: l.decimals, raw: l.raw, amount: null, priceUsd: null, priceStatus: 'no-price', valueUsd: null, counted: l.counted, wallets: [{ walletId: l.walletId, raw: l.raw }], explorerUrl: l.explorerUrl, details: l.details })
  }

  const holdings = [...merged.values()].filter((h) => h.raw !== '0')
  for (const h of holdings) {
    h.amount = toAmount(h.raw, h.decimals)
    const p = price(h.networkKey, h.assetId, prices)
    h.priceUsd = p.usd
    h.priceStatus = p.status
    if (h.symbol === null && p.symbol) {
      h.symbol = p.symbol
      h.symbolFromPrice = true
    }
    h.valueUsd = p.usd !== null && h.amount !== null ? h.amount * p.usd : null
  }
  holdings.sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || a.networkKey.localeCompare(b.networkKey) || (a.symbol ?? '').localeCompare(b.symbol ?? ''))

  const counted = holdings.filter((h) => h.counted && h.valueUsd !== null)
  const totalUsd = counted.reduce((s, h) => s + (h.valueUsd ?? 0), 0)
  const nets = [...new Set(holdings.map((h) => h.networkKey))]
  const byNetwork = nets
    .map((k) => {
      const here = holdings.filter((h) => h.networkKey === k)
      const value = here.filter((h) => h.counted && h.valueUsd !== null).reduce((s, h) => s + (h.valueUsd ?? 0), 0)
      return { networkKey: k, valueUsd: value, share: totalUsd > 0 ? value / totalUsd : 0, holdings: here.length, unpriced: here.filter((h) => h.counted && h.valueUsd === null && h.priceStatus !== 'test-network').length, testnet: networkByKey(k)?.environment === 'testnet' }
    })
    .sort((a, b) => b.valueUsd - a.valueUsd || a.networkKey.localeCompare(b.networkKey))
  const sum = (cat: Holding['category']) => counted.filter((h) => h.category === cat).reduce((s, h) => s + (h.valueUsd ?? 0), 0)
  const failed = coverage.filter((c) => [c.balance, c.tokens, c.positions].some((x) => x === 'error' || x === 'stale')).length
  const limited = coverage.filter((c) => c.tokens === 'limited' || c.tokens === 'known-list').length
  return {
    generatedAt: times.newest ?? now.toISOString(),
    oldestAt: times.oldest,
    holdings,
    totalUsd,
    pricedCount: counted.length,
    // A test network's assets have no market value by nature, so they are not "missing a price".
    unpricedCount: holdings.filter((h) => h.counted && h.valueUsd === null && h.priceStatus !== 'test-network').length,
    byNetwork,
    byCategory: { liquid: sum('liquid'), staking: sum('staking') },
    coverage: { entries: coverage, failed, limited, complete: failed === 0 && coverage.length > 0 },
    wallets: new Set(coverage.map((c) => c.walletId)).size,
    networks: new Set(coverage.map((c) => c.networkKey)).size,
  }
}

export interface Exposure {
  /** Shares of the counted, priced value. */
  byFamily: Array<{ family: string; valueUsd: number; share: number }>
  byClass: Record<AssetClass | 'staking-locked', { valueUsd: number; share: number }>
  topAssetShare: number
  topNetworkShare: number
  /** Money that is staked or waiting to be withdrawn, so it is not freely movable now. */
  lockedShare: number
  /** What this cannot see: exposure through DeFi protocols. No source of such positions was adopted. */
  indirect: 'not-available'
}

/** Concentration and exposure from the holdings. Direct exposure only: positions inside DeFi protocols are not read. */
export function exposureOf(p: Portfolio): Exposure {
  const counted = p.holdings.filter((h) => h.counted && h.valueUsd !== null)
  const total = p.totalUsd
  const share = (v: number) => (total > 0 ? v / total : 0)
  const fam = new Map<string, number>()
  const cls: Record<AssetClass | 'staking-locked', number> = { native: 0, 'wrapped-native': 0, stablecoin: 0, other: 0, 'staking-locked': 0 }
  for (const h of counted) {
    const v = h.valueUsd ?? 0
    const locked = h.category === 'staking' && (h.positionKind === 'delegated' || h.positionKind === 'pending-withdrawal')
    if (locked) cls['staking-locked'] += v
    else cls[classOf(h.networkKey, h.assetId)] += v
    const f = familyOf(h.networkKey, h.assetId, h.symbol)
    fam.set(f, (fam.get(f) ?? 0) + v)
  }
  const byFamily = [...fam.entries()].map(([family, valueUsd]) => ({ family, valueUsd, share: share(valueUsd) })).sort((a, b) => b.valueUsd - a.valueUsd)
  const byClass = Object.fromEntries(Object.entries(cls).map(([k, v]) => [k, { valueUsd: v, share: share(v) }])) as Exposure['byClass']
  return { byFamily, byClass, topAssetShare: byFamily[0]?.share ?? 0, topNetworkShare: p.byNetwork[0]?.share ?? 0, lockedShare: byClass['staking-locked'].share, indirect: 'not-available' }
}

/** The same portfolio seen through one wallet: its own amounts, its own total, its own distribution. Nothing is read again. */
export function forWallet(p: Portfolio, walletId: string | null): Portfolio {
  if (walletId === null) return p
  const holdings: Holding[] = []
  for (const h of p.holdings) {
    const part = h.wallets.find((w) => w.walletId === walletId)
    if (!part || part.raw === '0') continue
    const amount = h.decimals === null ? null : Number(part.raw) / 10 ** h.decimals
    holdings.push({ ...h, raw: part.raw, amount, valueUsd: h.priceUsd !== null && amount !== null ? amount * h.priceUsd : null, wallets: [part] })
  }
  const counted = holdings.filter((h) => h.counted && h.valueUsd !== null)
  const totalUsd = counted.reduce((s, h) => s + (h.valueUsd ?? 0), 0)
  const byNetwork = [...new Set(holdings.map((h) => h.networkKey))]
    .map((k) => {
      const here = holdings.filter((h) => h.networkKey === k)
      const value = here.filter((h) => h.counted && h.valueUsd !== null).reduce((s, h) => s + (h.valueUsd ?? 0), 0)
      return { networkKey: k, valueUsd: value, share: totalUsd > 0 ? value / totalUsd : 0, holdings: here.length, unpriced: here.filter((h) => h.counted && h.valueUsd === null && h.priceStatus !== 'test-network').length, testnet: networkByKey(k)?.environment === 'testnet' }
    })
    .sort((a, b) => b.valueUsd - a.valueUsd || a.networkKey.localeCompare(b.networkKey))
  const sum = (cat: Holding['category']) => counted.filter((h) => h.category === cat).reduce((s, h) => s + (h.valueUsd ?? 0), 0)
  const entries = p.coverage.entries.filter((c) => c.walletId === walletId)
  const failed = entries.filter((c) => [c.balance, c.tokens, c.positions].some((x) => x === 'error' || x === 'stale')).length
  return {
    ...p,
    holdings,
    totalUsd,
    pricedCount: counted.length,
    // A test network's assets have no market value by nature, so they are not "missing a price".
    unpricedCount: holdings.filter((h) => h.counted && h.valueUsd === null && h.priceStatus !== 'test-network').length,
    byNetwork,
    byCategory: { liquid: sum('liquid'), staking: sum('staking') },
    coverage: { entries, failed, limited: entries.filter((c) => c.tokens === 'limited' || c.tokens === 'known-list').length, complete: failed === 0 && entries.length > 0 },
    wallets: entries.length > 0 ? 1 : 0,
    networks: new Set(entries.map((c) => c.networkKey)).size,
  }
}
