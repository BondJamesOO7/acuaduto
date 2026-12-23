import { NETWORK_LOGOS } from '@/features/network/logos'
import { NETWORKS } from '@/shared/networks'

/**
 * The 18 planets of the Web3 constellation: which network, on which orbit, in which slot. One place, stable ids.
 * The order of the orbits is a way of grouping the picture. It says nothing about the weight or the volume of a network.
 *
 * An id is the registry key of the network when the registry has it ('ethereum', 'base', ...), so a planet can later open the
 * page of its network without a lookup table. Networks the product cannot read yet carry an id of their own and are marked
 * 'planned': they are drawn, but nothing opens, nothing is queried and nothing about them is claimed.
 */
export type ConstellationKind = 'main' | 'testnet'
/** How far the product goes with a network today. 'planned' means the planet is drawn and nothing else exists yet. */
export type Integration = 'active' | 'limited' | 'planned'
export type Badge = 'light' | 'dark'

export interface ConstellationNetwork {
  /** Stable id. Never changes, never reused. */
  id: string
  name: string
  /** 1 (inner) to 6 (outer, test networks only). */
  orbit: 1 | 2 | 3 | 4 | 5 | 6
  /** 0, 1 or 2: the three places of an orbit, around 12 o'clock, 4 o'clock and 8 o'clock. */
  slot: 0 | 1 | 2
  kind: ConstellationKind
  /** The network's own mark. */
  logo: string
  /** The disc behind the logo, chosen so the mark stays readable (a lime logo needs a dark disc). */
  badge: Badge
  /** The key in the network registry, when the product reads this network. */
  registryKey: string | null
}

type Row = [id: string, name: string, orbit: ConstellationNetwork['orbit'], slot: ConstellationNetwork['slot'], opts?: { badge?: Badge; registryKey?: string | null }]

const ROWS: Row[] = [
  // Orbit 1: Ethereum and its scaling networks
  ['ethereum', 'Ethereum', 1, 0, { registryKey: 'ethereum' }],
  ['arbitrum', 'Arbitrum', 1, 1, { registryKey: 'arbitrum' }],
  ['polygon', 'Polygon', 1, 2, { registryKey: 'polygon' }],
  // Orbit 2: the EVM ecosystem
  ['base', 'Base', 2, 0, { registryKey: 'base' }],
  ['bnb', 'BNB Chain', 2, 1, { registryKey: 'bnb' }],
  ['avalanche', 'Avalanche', 2, 2, { registryKey: 'avalanche' }],
  // Orbit 3: independent ecosystems
  ['solana', 'Solana', 3, 0, { registryKey: 'solana' }],
  ['sui', 'Sui', 3, 1, { registryKey: 'sui' }],
  ['cardano', 'Cardano', 3, 2, { registryKey: 'cardano' }],
  // Orbit 4: emerging ecosystems
  ['hyperevm', 'HyperEVM', 4, 0, { registryKey: 'hyperevm' }],
  ['arc', 'Arc', 4, 1, { registryKey: 'arc' }],
  ['robinhood-chain', 'Robinhood Chain', 4, 2, { badge: 'dark', registryKey: 'robinhood-chain' }],
  // Orbit 5: other networks
  ['near', 'NEAR Protocol', 5, 0, { badge: 'dark', registryKey: 'near' }],
  ['ton', 'TON', 5, 1, { registryKey: 'ton' }],
  ['tron', 'TRON', 5, 2, { registryKey: 'tron' }],
  // Orbit 6: test networks
  ['base-sepolia', 'Base Sepolia', 6, 0, { registryKey: 'base-sepolia' }],
  ['ethereum-sepolia', 'Ethereum Sepolia', 6, 1, { registryKey: 'ethereum-sepolia' }],
  ['arc-testnet', 'Arc Testnet', 6, 2, { registryKey: 'arc-testnet' }],
]

export const CONSTELLATION: readonly ConstellationNetwork[] = ROWS.map(([id, name, orbit, slot, opts]) => ({
  id,
  name,
  orbit,
  slot,
  kind: orbit === 6 ? 'testnet' : 'main',
  logo: NETWORK_LOGOS[id] ?? '',
  badge: opts?.badge ?? 'light',
  registryKey: opts?.registryKey ?? null,
}))

export const ORBIT_COUNT = 6
export const PLANETS_PER_ORBIT = 3

/** Today's integration of a planet, read from the registry so it can never say more than the product does. */
export function integrationOf(n: ConstellationNetwork): Integration {
  if (!n.registryKey) return 'planned'
  const def = NETWORKS.find((x) => x.key === n.registryKey)
  if (def?.state === 'active') return 'active'
  if (def?.state === 'limited') return 'limited'
  return 'planned'
}

export function orbitNetworks(orbit: number): ConstellationNetwork[] {
  return CONSTELLATION.filter((n) => n.orbit === orbit).sort((a, b) => a.slot - b.slot)
}
