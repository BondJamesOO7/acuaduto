import type { NativeAmount, NativeToken } from '@/shared/networkData'
import type { PositionKind, PositionsData, PriceQuote, Position } from '@/shared/portfolioData'
import type { NetworkFamily } from '@/shared/networks'

/** A public address the person follows, with the networks it is read on. Stored in the browser only. */
export interface SavedWallet {
  id: string
  label: string
  /** How it came to be followed. An address that is connected now is told apart from this on screen, by what the extension says. */
  origin: 'connected' | 'manual'
  /** False: still followed, but left out of the consolidated portfolio and not read automatically. */
  included: boolean
  family: NetworkFamily
  /** In the network family's native, normalised form (EVM: lower case). */
  address: string
  networks: string[]
  addedAt: string
}

/** What one read gave: data, a failure (with its code), a capability the network does not have, or "not asked". */
/** ok with `stale`: the latest attempt failed (code), so the data is the last good reading, from `at`. */
export type Read<T> = { status: 'ok'; data: T; stale?: { at: string; code: string } } | { status: 'error'; code: string } | { status: 'unsupported'; reason: string } | { status: 'skipped' }

export interface WalletNetworkInput {
  walletId: string
  networkKey: string
  balance: Read<NativeAmount>
  tokens: Read<{ items: NativeToken[]; more: boolean }>
  positions: Read<PositionsData>
}

export interface NetworkPrices {
  status: 'ok' | 'error' | 'test-network'
  quotes: Record<string, PriceQuote>
}
/** Prices by network key. */
export type PriceBook = Record<string, NetworkPrices>

export type PriceStatus = 'priced' | 'no-price' | 'low-confidence' | 'price-failed' | 'test-network' | 'not-for-sale'
export type Category = 'liquid' | 'staking'

export interface Holding {
  /** networkKey|layer|category|assetId|positionKind: one line per asset on one network and layer, whichever wallets hold it. */
  key: string
  networkKey: string
  layer: 'native-chain' | 'hypercore'
  category: Category
  /** For staking lines: what the money is doing there. */
  positionKind: PositionKind | null
  assetId: string
  symbol: string | null
  /** True when the chain gave no symbol and the one shown is the price source's. */
  symbolFromPrice: boolean
  name: string | null
  decimals: number | null
  raw: string
  /** Quantity in whole units, for display and for value. Null when the decimals are unknown (the raw units are shown instead). */
  amount: number | null
  priceUsd: number | null
  priceStatus: PriceStatus
  valueUsd: number | null
  /** False for amounts that are already inside another line, so adding them would count the money twice. */
  counted: boolean
  wallets: Array<{ walletId: string; raw: string }>
  explorerUrl: string | null
  details: Position['details']
}

/** known-list: only a list of well-known tokens was asked for, so what is on the list is complete and anything else is not seen. limited: the list has more pages than were read. */
export type ReadState = 'ok' | 'stale' | 'error' | 'limited' | 'known-list' | 'unsupported' | 'skipped'
export interface CoverageEntry {
  walletId: string
  networkKey: string
  balance: ReadState
  tokens: ReadState
  positions: ReadState
  /** What went wrong, section by section, with the time of the last good data kept when there is one. */
  problems: Array<{ section: 'balance' | 'tokens' | 'positions'; code: string; keptAt: string | null }>
}

export interface Portfolio {
  /** The time of the newest successful reading in it. */
  generatedAt: string
  /** The time of the oldest reading in it (a failed refresh leaves an older one in place). */
  oldestAt: string | null
  holdings: Holding[]
  totalUsd: number
  /** Value of the counted, priced holdings. Everything else is listed as unpriced, never as zero. */
  pricedCount: number
  unpricedCount: number
  byNetwork: Array<{ networkKey: string; valueUsd: number; share: number; holdings: number; unpriced: number; testnet: boolean }>
  byCategory: { liquid: number; staking: number }
  coverage: { entries: CoverageEntry[]; failed: number; limited: number; complete: boolean }
  wallets: number
  networks: number
}
