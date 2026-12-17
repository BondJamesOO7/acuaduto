import { CHAINS, type ChainEntry } from '../../chains/registry.js'

/**
 * The network dimension of every piece of data. Built from the one chain registry (`src/chains/registry.ts`), so there is
 * no second list of networks. A planned chain is known but cannot be read: nothing here invents an RPC, a chain id or a
 * credential. Turning a network on is a registry change plus a data source binding (see server/intelligence/sources.ts).
 */
export interface ChainDescriptor {
  /** Registry key, for example "base-sepolia". Stable in URLs and storage. */
  key: string
  /** CAIP-2 identifier, for example "eip155:84532". The network part of every entity id. */
  caip2: string
  chainId: number
  name: string
  status: 'active' | 'planned'
  /** Block explorer base URL from the chain definition, without a trailing slash. */
  explorerUrl: string | null
  nativeSymbol: string
  isTestnet: boolean
}

function describe(entry: ChainEntry): ChainDescriptor | null {
  if (!entry.chain) return null
  return {
    key: entry.key,
    caip2: `eip155:${entry.chain.id}`,
    chainId: entry.chain.id,
    name: entry.label,
    status: entry.status,
    explorerUrl: entry.chain.blockExplorers?.default.url.replace(/\/+$/, '') ?? null,
    nativeSymbol: entry.chain.nativeCurrency.symbol,
    isTestnet: entry.chain.testnet === true,
  }
}

/** Every chain that has a definition (active or planned). A chain without a definition has no id, so it is not listed. */
export function chainCatalog(): ChainDescriptor[] {
  return CHAINS.flatMap((entry) => {
    const d = describe(entry)
    return d ? [d] : []
  })
}

export type ChainLookup = { ok: true; chain: ChainDescriptor } | { ok: false; reason: 'unknown' | 'not-enabled' }

/** Finds a chain by registry key, CAIP-2 id or numeric chain id, and refuses everything that is not switched on. */
export function lookupActiveChain(input: string | number): ChainLookup {
  const text = typeof input === 'number' ? String(input) : input.trim().toLowerCase()
  const found = chainCatalog().find((c) => c.key === text || c.caip2 === text || String(c.chainId) === text)
  if (!found) return { ok: false, reason: 'unknown' }
  return found.status === 'active' ? { ok: true, chain: found } : { ok: false, reason: 'not-enabled' }
}

export function activeChainCatalog(): ChainDescriptor[] {
  return chainCatalog().filter((c) => c.status === 'active')
}
