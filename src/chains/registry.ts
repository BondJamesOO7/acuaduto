import { baseSepolia, sepolia } from 'viem/chains'
import type { Chain } from 'viem'

/**
 * Every network the product knows about, in one list. Adding a chain is one entry here: the wallet connection, the data
 * services and the screens read this list and never hard code a network.
 *
 * Rules for this first version:
 * - Base is the priority ecosystem, and its testnet (Base Sepolia) is the only network that is switched on.
 * - Nothing here sends transactions. The product only reads data.
 * - Mainnet networks are listed as "planned" and carry no RPC or chain id yet. Switching one on needs an explicit
 *   decision, a review of the data providers and of the RPC plan.
 */
export type ChainStatus = 'active' | 'planned'

export interface ChainEntry {
  /** Stable key used in storage, URLs and API calls. Never a chain id, so it survives network changes. */
  key: string
  label: string
  status: ChainStatus
  /** The network used when a feature needs "the" network. Exactly one entry is primary. */
  primary?: boolean
  /** The viem definition. Null while the chain is only planned. */
  chain: Chain | null
  note?: string
}

export const CHAINS: readonly ChainEntry[] = [
  { key: 'base-sepolia', label: 'Base Sepolia', status: 'active', primary: true, chain: baseSepolia },
  { key: 'ethereum-sepolia', label: 'Ethereum Sepolia', status: 'planned', chain: sepolia, note: 'Second testnet, to prove the multichain paths.' },
  { key: 'base', label: 'Base', status: 'planned', chain: null, note: 'Mainnet. Needs an explicit decision and a review first.' },
]

export function activeChains(): ChainEntry[] {
  return CHAINS.filter((c) => c.status === 'active' && c.chain !== null)
}

export function primaryChain(): ChainEntry & { chain: Chain } {
  const entry = CHAINS.find((c) => c.primary && c.chain !== null)
  if (!entry || !entry.chain) throw new Error('The chain registry needs one primary chain with a definition.')
  return { ...entry, chain: entry.chain }
}

export function chainByKey(key: string): ChainEntry | undefined {
  return CHAINS.find((c) => c.key === key)
}

export function chainById(id: number | undefined): ChainEntry | undefined {
  return id === undefined ? undefined : CHAINS.find((c) => c.chain?.id === id)
}

/** The registry entry of an ACTIVE chain with this id. A planned chain is not "recognized": the app cannot read it yet. */
export function activeChainById(id: number | undefined): ChainEntry | undefined {
  return id === undefined ? undefined : CHAINS.find((c) => c.status === 'active' && c.chain?.id === id)
}
