import type { NetworkFamily } from './networks.js'

/**
 * Network intelligence: what is happening on a whole blockchain, never about one address. A reading here is keyed by the network
 * alone and carries no address. Every metric keeps what it is, how it was obtained, over which period, from which source, when,
 * how much of the period it covers, and what it cannot be used to say. A missing value is "unavailable" with a reason, never zero.
 */

export type StatsSection = 'network' | 'apps'

/** current: read now (or within the cache time). stale: the last good reading, kept after a failure. partial: covers only part of its period. */
export type Freshness = 'current' | 'stale' | 'partial' | 'unavailable' | 'rate-limited'

/** observed: a number the source reports. derived: computed by Meridian from observed numbers (the formula is in the definition). estimated: not used unless a source says so. */
export type Basis = 'observed' | 'derived' | 'estimated'

export type MetricId =
  | 'tx-throughput'
  | 'tx-per-block'
  | 'block-time'
  | 'gas-price'
  | 'tx-total'
  | 'tx-24h'
  | 'tx-daily'
  | 'active-accounts-daily'
  | 'utilization'
  | 'epoch-tx'
  | 'tvl'
  | 'dex-volume-24h'
  | 'active-addresses'

export type CaveatCode =
  | 'not-unique-users'
  | 'recent-sample-only'
  | 'counts-failed-transactions'
  | 'current-period-incomplete'
  | 'definition-is-the-sources'
  | 'third-party-labels'
  | 'tvl-is-not-usage'
  | 'testnet-is-not-adoption'
  | 'votes-excluded'
  | 'votes-included'
  | 'not-comparable'

export type SourceId = 'rpc-public' | 'blockscout' | 'solana-rpc' | 'sui-graphql' | 'koios' | 'defillama'

export interface MetricPeriod {
  kind: 'window' | 'day' | 'epoch' | 'since-genesis' | 'point'
  from: string | null
  to: string | null
  /** Length of the window when it is one, from the timestamps the source returned. */
  seconds: number | null
  /** False when the period is still running (today, the current epoch) or the sample covers only part of it. */
  complete: boolean
}

export interface SeriesPoint {
  from: string
  to: string
  value: string
  /** The period of this point is still running. */
  partial: boolean
}

export interface Metric {
  id: MetricId
  /** A decimal text, exact. Null when the metric could not be read. */
  value: string | null
  basis: Basis
  period: MetricPeriod
  /** The network this metric describes. A metric is never about an address. */
  scope: 'network'
  source: SourceId
  /** When the source was read. For a stale metric, when the last good reading was made. */
  retrievedAt: string
  /** How much of the period or of the network the numbers cover. */
  coverage: { kind: 'complete' | 'sample' | 'partial-period'; samples: number | null }
  caveats: CaveatCode[]
  freshness: Freshness
  series?: SeriesPoint[]
  /** Only for metrics that name things (applications). */
  items?: Array<{ name: string; category: string | null; value: string }>
}

export interface UnavailableMetric {
  id: MetricId
  reason: 'no-source' | 'source-failed' | 'rate-limited' | 'window-too-short'
}

export interface NetworkStatsResponse {
  network: { key: string; scope: string; family: NetworkFamily }
  /** Always "network": this answer is about the whole chain and does not depend on any address. */
  scopeKind: 'network'
  section: StatsSection
  generatedAt: string
  metrics: Metric[]
  unavailable: UnavailableMetric[]
  sources: SourceId[]
}

/** What each network can offer, by source. Used to say "no source" for the rest instead of showing a gap. */
export const NETWORK_METRICS: Record<string, { network: MetricId[]; apps: MetricId[] }> = {
  ethereum: { network: ['tx-throughput', 'tx-per-block', 'block-time', 'gas-price', 'tx-total', 'tx-daily', 'active-accounts-daily', 'utilization'], apps: ['tvl', 'dex-volume-24h'] },
  'ethereum-sepolia': { network: ['tx-throughput', 'tx-per-block', 'block-time', 'gas-price', 'tx-total', 'tx-daily', 'active-accounts-daily', 'utilization'], apps: [] },
  'base-sepolia': { network: ['tx-total', 'tx-daily', 'active-accounts-daily', 'utilization'], apps: [] },
  base: { network: ['tx-throughput', 'tx-per-block', 'block-time', 'gas-price'], apps: ['tvl', 'dex-volume-24h'] },
  avalanche: { network: ['tx-throughput', 'tx-per-block', 'block-time', 'gas-price'], apps: ['tvl', 'dex-volume-24h'] },
  bnb: { network: ['tx-throughput', 'tx-per-block', 'block-time', 'gas-price'], apps: ['tvl', 'dex-volume-24h'] },
  hyperevm: { network: ['tx-throughput', 'tx-per-block', 'block-time', 'gas-price'], apps: [] },
  solana: { network: ['tx-throughput', 'tx-total'], apps: ['tvl', 'dex-volume-24h'] },
  sui: { network: ['tx-throughput', 'tx-24h', 'tx-total'], apps: ['tvl', 'dex-volume-24h'] },
  cardano: { network: ['epoch-tx'], apps: ['tvl', 'dex-volume-24h'] },
  ton: { network: [], apps: ['tvl', 'dex-volume-24h'] },
  tron: { network: [], apps: ['tvl', 'dex-volume-24h'] },
  near: { network: [], apps: ['tvl', 'dex-volume-24h'] },
  arbitrum: { network: [], apps: ['tvl', 'dex-volume-24h'] },
  polygon: { network: [], apps: ['tvl', 'dex-volume-24h'] },
  arc: { network: [], apps: [] },
  'arc-testnet': { network: [], apps: [] },
  'robinhood-chain': { network: [], apps: [] },
}

/** The metric no free source defines in a way that can be defended on every network. Always listed as unavailable. */
export const ALWAYS_UNAVAILABLE: MetricId[] = ['active-addresses']
