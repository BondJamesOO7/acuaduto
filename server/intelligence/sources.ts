import type { Capability } from '../../src/shared/intelligence/types.js'

/**
 * The sources the Data Intelligence Layer can use, described apart from the code that calls them. The domain asks for a
 * capability on a chain ("token holdings on Base Sepolia"); the registry says which approved source answers. Provider names
 * never appear in the domain code, so a source can be replaced without touching it.
 *
 * Only sources that are already integrated and approved are registered. Adding a source means writing its adapter and adding
 * a descriptor here; nothing is registered for a provider that was not approved.
 */
export interface SourceDescriptor {
  id: string
  label: string
  kind: 'rpc' | 'indexer'
  capabilities: Capability[]
  /** Registry keys of the chains this source is bound to. */
  chains: string[]
  /** Whether the source needs a credential. Credentials live on the server only. */
  needsCredential: boolean
}

/** The contract a future source adapter has to meet. No adapter beyond the two in server/engine implements it yet. */
export interface DataSourcePort<TRequest, TRaw> {
  readonly descriptor: SourceDescriptor
  fetch(request: TRequest): Promise<TRaw>
}

export class SourceRegistry {
  constructor(private readonly descriptors: SourceDescriptor[]) {}

  /** The source for a capability on a chain, or null when none is registered (for example when the indexer is turned off). */
  select(capability: Capability, chainKey: string): SourceDescriptor | null {
    return this.descriptors.find((d) => d.capabilities.includes(capability) && d.chains.includes(chainKey)) ?? null
  }

  list(): SourceDescriptor[] {
    return this.descriptors.map((d) => ({ ...d, capabilities: [...d.capabilities], chains: [...d.chains] }))
  }
}

/** The two integrated sources, bound to Base Sepolia. The indexer is left out when it is turned off by configuration. */
export function defaultSources(options: { indexerEnabled: boolean; chains?: string[] }): SourceDescriptor[] {
  const chains = options.chains ?? ['base-sepolia']
  return [
    { id: 'rpc', label: 'Base Sepolia RPC', kind: 'rpc', capabilities: ['native-balance'], chains, needsCredential: false },
    ...(options.indexerEnabled
      ? [{ id: 'blockscout', label: 'Blockscout', kind: 'indexer' as const, capabilities: ['token-holdings', 'account-transactions', 'token-transfers'] as Capability[], chains, needsCredential: false }]
      : []),
  ]
}
