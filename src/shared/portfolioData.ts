import type { NSection } from './networkData.js'

/**
 * What the server says about money: prices of assets and staking positions. Both are about named assets or one address on one
 * network, and both say where they came from. A price that is missing is "missing", never zero.
 */

export interface PriceQuote {
  usd: number
  symbol: string | null
  /** The source's own confidence in the price, 0 to 1, when it gives one. */
  confidence: number | null
  /** Unix seconds of the price, when the source gives it. */
  at: number | null
  /** Who priced it, when it is not the default source (DefiLlama). */
  source?: 'tonapi'
}

export interface PricesResponse {
  network: { key: string; scope: string }
  scopeKind: 'prices'
  generatedAt: string
  source: 'defillama-coins'
  quotes: Record<string, PriceQuote>
  /** Asked for and not priced by the source. */
  missing: string[]
  /** Set when no price is looked up at all, for example on a test network. */
  reason: 'test-network' | null
}

export type PositionKind = 'delegated' | 'undelegated' | 'pending-withdrawal' | 'rewards' | 'spot'
export type PositionProtocol = 'hyperliquid-staking' | 'hyperliquid-spot' | 'sui-staking' | 'cardano-delegation' | 'ton-staking' | 'tron-staking' | 'near-staking'

export interface Position {
  id: string
  networkKey: string
  /** native-chain: the chain itself. hypercore: Hyperliquid's own L1 state, which is not the HyperEVM. */
  layer: 'native-chain' | 'hypercore'
  protocol: PositionProtocol
  kind: PositionKind
  /** What to price it by: "native", or "hypercore:HYPE". */
  assetId: string
  symbol: string
  /** Exact integer in the asset's smallest unit. */
  raw: string
  decimals: number
  /**
   * False when the amount is already inside a balance that is counted elsewhere (a Cardano delegation does not move funds),
   * so adding it would count the same money twice.
   */
  counted: boolean
  details: {
    validator?: string | null
    pool?: string | null
    /** ISO time until which a delegation is locked, when the source gives it. */
    lockedUntil?: string | null
    activationEpoch?: number | null
    /** For the pending withdrawals: how many. */
    count?: number | null
    /** For rewards: the period the amount covers, in days. */
    periodDays?: number | null
    /** For a Cardano stake account: its total covers every address of the stake key, not only the one looked up. */
    scope?: 'stake-account' | null
  }
}

/** A network resource that is not money: how much of it an account has and has used (TRON bandwidth and energy). */
export interface PositionResource {
  id: 'bandwidth' | 'energy'
  used: number
  limit: number
}

export interface PositionsData {
  positions: Position[]
  resources?: PositionResource[]
  /** What this network's source does not tell, as codes the screen writes in words. */
  notes: Array<'rewards-not-read' | 'withdrawal-dates-not-given' | 'stake-account-wide' | 'no-defi-source' | 'list-truncated'>
}

export interface PositionsResponse {
  network: { key: string; scope: string }
  address: string
  section: 'positions'
  generatedAt: string
  result: NSection<PositionsData>
}
