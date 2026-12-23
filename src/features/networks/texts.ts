import { T } from '@/lib/i18n'
import type { Basis, CaveatCode, Freshness, MetricId, UnavailableMetric } from '@/shared/networkStats'
import type { NetworkFamily } from '@/shared/networks'

/** Every sentence a network reading can show, by code, so the server sends codes and numbers and the screen writes the words. */

export const METRIC_LABEL: Record<MetricId, string> = {
  'tx-throughput': T('Transactions per second'),
  'tx-per-block': T('Transactions per block'),
  'block-time': T('Time between blocks'),
  'gas-price': T('Gas price'),
  'tx-total': T('All transactions so far'),
  'tx-24h': T('Transactions in about a day'),
  'tx-daily': T('Transactions per day'),
  'active-accounts-daily': T('Active accounts per day'),
  utilization: T('Block space in use'),
  'epoch-tx': T('Transactions per epoch'),
  tvl: T('Value locked in applications'),
  'dex-volume-24h': T('Exchange trading volume, 24 hours'),
  'active-addresses': T('Active addresses, one definition for every chain'),
}

const DEF_GENERIC = {
  'tx-per-block': T('Transactions in the sampled blocks divided by the number of blocks.'),
  'block-time': T('Time between the oldest and the newest sampled block, divided by the number of intervals between them.'),
  'gas-price': T('The gas price the node reports now. It is the node\'s estimate, not what every transaction pays.'),
  'tx-24h': T('Change of the network\'s own transaction counter between the two checkpoints shown, about a day apart.'),
  'tx-daily': T('Transactions per UTC day as the indexer counts them. The current day is still running.'),
  'active-accounts-daily': T('Accounts the indexer counts as active in a UTC day. The definition is the indexer\'s, and the current day is still running.'),
  utilization: T('Share of block gas used, as the indexer reports it.'),
  'epoch-tx': T('Transactions in a Cardano epoch, which lasts five days. The latest epoch is still running and is marked.'),
  tvl: T('Value locked in applications on this chain, in US dollars, as DefiLlama reports it. It measures funds held, not usage.'),
  'dex-volume-24h': T('Trading volume of decentralized exchanges on this chain over 24 hours, in US dollars, as DefiLlama reports it.'),
  'active-addresses': T('Unique addresses active in a period, with one definition on every chain. No free source gives this.'),
} as const

const DEF_BY_FAMILY: Partial<Record<MetricId, Partial<Record<NetworkFamily, string>>>> = {
  'tx-throughput': {
    evm: T('Transactions in the newest sampled blocks divided by the seconds between the oldest and the newest block of the sample.'),
    solana: T('Non-vote transactions of the last 60 one-minute samples divided by the seconds they cover.'),
    sui: T('Change of the network\'s own transaction counter between two checkpoints, divided by the seconds between them.'),
  },
  'tx-total': {
    evm: T('The indexer\'s count of all transactions since the chain began.'),
    solana: T('The node\'s count of all transactions since genesis, vote transactions included.'),
    sui: T('The network\'s own running total of transactions at the latest checkpoint.'),
  },
}

export function definitionOf(id: MetricId, family: NetworkFamily): string {
  return DEF_BY_FAMILY[id]?.[family] ?? (DEF_GENERIC as Record<string, string>)[id] ?? ''
}

export const CAVEAT_TEXT: Record<CaveatCode, string> = {
  'not-unique-users': T('This is not a count of people or of unique users.'),
  'recent-sample-only': T('It describes a short recent window, not a day or a long-run average.'),
  'counts-failed-transactions': T('Failed transactions are counted too.'),
  'current-period-incomplete': T('The latest period is still running, so its number is not final.'),
  'definition-is-the-sources': T('The definition is the source\'s own and was not checked by Meridian.'),
  'third-party-labels': T('Names and totals are labels published by DefiLlama. Meridian does not verify them.'),
  'tvl-is-not-usage': T('Value locked says how much is held in applications, not how much they are used.'),
  'testnet-is-not-adoption': T('Test network activity is not adoption.'),
  'votes-excluded': T('Consensus vote transactions are left out.'),
  'votes-included': T('Consensus vote transactions are included, so most of it is not user activity.'),
  'not-comparable': T('Do not compare this number with another network: definitions and windows differ.'),
}

export const UNAVAILABLE_TEXT: Record<UnavailableMetric['reason'], string> = {
  'no-source': T('No free source gives this with a definition that can be defended.'),
  'source-failed': T('The source did not answer. This is not zero.'),
  'rate-limited': T('The source is limiting requests. This is not zero.'),
  'window-too-short': T('The sample is too short to give a reliable rate.'),
}

export const FRESHNESS_TEXT: Record<Freshness, string> = {
  current: T('Current'),
  stale: T('Last reading'),
  partial: T('Partial'),
  unavailable: T('Unavailable'),
  'rate-limited': T('Rate limited'),
}
export const FRESHNESS_HELP: Record<Freshness, string> = {
  current: T('Read just now from the source.'),
  stale: T('The source failed, so this is the last good reading, with its own time.'),
  partial: T('The period of this number is still running.'),
  unavailable: T('There is no reading.'),
  'rate-limited': T('The source is limiting requests.'),
}
export const BASIS_TEXT: Record<Basis, string> = { observed: T('Observed'), derived: T('Derived'), estimated: T('Estimated') }
export const BASIS_HELP: Record<Basis, string> = {
  observed: T('A number the source reports.'),
  derived: T('Computed by Meridian from numbers the source reports. The definition shows how.'),
  estimated: T('An estimate the source itself labels as one.'),
}

export const ARCH_TEXT: Record<NetworkFamily, string> = {
  evm: T('EVM chain: accounts and smart contracts, with transactions grouped in blocks.'),
  solana: T('Solana: accounts and programs, with transactions confirmed in slots.'),
  sui: T('Sui: an object-centric chain, with transactions grouped in checkpoints.'),
  cardano: T('Cardano: an extended UTxO chain, with time counted in epochs of five days.'),
  ton: T('TON: accounts that are smart contracts, talking by messages, with tokens called jettons.'),
  tron: T('TRON: accounts with bandwidth and energy resources, and tokens on TRC-10 and TRC-20.'),
  near: T('NEAR: named accounts with access keys, on a chain split into shards.'),
}

export const SCOPE_NETWORK = T('Whole network')
export const SCOPE_ADDRESS = T('One address')
