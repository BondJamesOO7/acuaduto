/**
 * Stable, explicit identifiers for every entity. The network is part of every id, so the same address on two networks is
 * two different entities, and a wallet is never merged with another wallet. Ids are plain strings, safe to store and compare.
 *
 *   chain:eip155:84532
 *   address:eip155:84532:0x...            wallet or contract account (lower case hex)
 *   tx:eip155:84532:0x<64 hex>
 *   event:eip155:84532:0x<64 hex>:<logIndex>
 *   token:eip155:84532:0x...              ERC-20 contract seen as a token
 *   native:eip155:84532                   the native asset of the network
 *   block:eip155:84532:<number>
 */
export type EntityType = 'chain' | 'address' | 'tx' | 'event' | 'token' | 'native' | 'block'
export type EntityId = string & { readonly __entity?: true }

const CAIP2 = /^eip155:\d{1,12}$/
const ADDRESS = /^0x[0-9a-f]{40}$/
const HASH = /^0x[0-9a-f]{64}$/

export type ParsedEntityId =
  | { type: 'chain'; caip2: string }
  | { type: 'native'; caip2: string }
  | { type: 'address'; caip2: string; address: string }
  | { type: 'token'; caip2: string; address: string }
  | { type: 'tx'; caip2: string; hash: string }
  | { type: 'event'; caip2: string; hash: string; logIndex: number }
  | { type: 'block'; caip2: string; number: number }

export const entityId = {
  chain: (caip2: string): EntityId => `chain:${caip2}`,
  native: (caip2: string): EntityId => `native:${caip2}`,
  address: (caip2: string, address: string): EntityId => `address:${caip2}:${address.toLowerCase()}`,
  token: (caip2: string, contract: string): EntityId => `token:${caip2}:${contract.toLowerCase()}`,
  tx: (caip2: string, hash: string): EntityId => `tx:${caip2}:${hash.toLowerCase()}`,
  event: (caip2: string, hash: string, logIndex: number): EntityId => `event:${caip2}:${hash.toLowerCase()}:${logIndex}`,
  block: (caip2: string, n: number): EntityId => `block:${caip2}:${n}`,
}

/** Reads an id back into its parts. Returns null for anything that is not exactly one of the formats above. */
export function parseEntityId(id: unknown): ParsedEntityId | null {
  if (typeof id !== 'string') return null
  const parts = id.split(':')
  const [type, scheme, ref] = parts
  const caip2 = `${scheme}:${ref}`
  if (!CAIP2.test(caip2)) return null
  const rest = parts.slice(3)
  switch (type) {
    case 'chain':
    case 'native':
      return parts.length === 3 ? { type, caip2 } : null
    case 'address':
      return rest.length === 1 && ADDRESS.test(rest[0]) ? { type, caip2, address: rest[0] } : null
    case 'token':
      return rest.length === 1 && ADDRESS.test(rest[0]) ? { type, caip2, address: rest[0] } : null
    case 'tx':
      return rest.length === 1 && HASH.test(rest[0]) ? { type, caip2, hash: rest[0] } : null
    case 'event': {
      const logIndex = Number(rest[1])
      return rest.length === 2 && HASH.test(rest[0]) && /^\d{1,9}$/.test(rest[1]) && Number.isSafeInteger(logIndex) ? { type, caip2, hash: rest[0], logIndex } : null
    }
    case 'block': {
      const number = Number(rest[0])
      return rest.length === 1 && /^\d{1,15}$/.test(rest[0]) && Number.isSafeInteger(number) ? { type, caip2, number } : null
    }
    default:
      return null
  }
}

/** The network of an id, or null when the id is not valid. */
export function networkOf(id: unknown): string | null {
  return parseEntityId(id)?.caip2 ?? null
}
