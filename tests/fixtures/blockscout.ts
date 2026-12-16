/** Provider answers modeled on real Blockscout responses (field names and shapes), with made up addresses and hashes. */
export const WALLET = '0x1111111111111111111111111111111111111111'
export const OTHER = '0x2222222222222222222222222222222222222222'
export const TOKEN_A = '0x3333333333333333333333333333333333333333'
export const TOKEN_B = '0x4444444444444444444444444444444444444444'
export const HASH_1 = `0x${'a'.repeat(64)}`
export const HASH_2 = `0x${'b'.repeat(64)}`
export const HASH_3 = `0x${'c'.repeat(64)}`

export const page = (items: unknown[], next: unknown = null) => ({ items, next_page_params: next })

export function tokenRow(over: { address?: unknown; name?: unknown; symbol?: unknown; decimals?: unknown; type?: unknown; value?: unknown; icon?: unknown; reputation?: unknown } = {}) {
  return {
    token: {
      address_hash: over.address ?? TOKEN_A,
      name: 'name' in over ? over.name : 'Test Dollar',
      symbol: 'symbol' in over ? over.symbol : 'TUSD',
      decimals: 'decimals' in over ? over.decimals : '6',
      type: over.type ?? 'ERC-20',
      icon_url: 'icon' in over ? over.icon : null,
      reputation: over.reputation ?? 'ok',
      holders_count: '10',
    },
    token_id: null,
    token_instance: null,
    value: 'value' in over ? over.value : '1500000',
  }
}

const party = (hash: string | null) => (hash ? { hash, is_contract: false, name: null } : null)

export function txRow(over: { hash?: unknown; from?: string | null; to?: string | null; value?: unknown; status?: unknown; timestamp?: unknown; block?: unknown; types?: unknown; method?: unknown; created?: unknown } = {}) {
  return {
    hash: over.hash ?? HASH_1,
    timestamp: 'timestamp' in over ? over.timestamp : '2026-12-16T13:19:54.000000Z',
    status: 'status' in over ? over.status : 'ok',
    result: 'success',
    value: 'value' in over ? over.value : '0',
    method: 'method' in over ? over.method : null,
    transaction_types: over.types ?? ['coin_transfer'],
    block_number: 'block' in over ? over.block : 72526630,
    from: party('from' in over ? (over.from ?? null) : WALLET),
    to: party('to' in over ? (over.to ?? null) : OTHER),
    created_contract: over.created ?? null,
  }
}

export function transferRow(over: { hash?: unknown; logIndex?: unknown; from?: string; to?: string; value?: unknown; decimals?: unknown; tokenType?: unknown; symbol?: unknown; timestamp?: unknown; method?: unknown; token?: unknown } = {}) {
  return {
    transaction_hash: over.hash ?? HASH_2,
    log_index: 'logIndex' in over ? over.logIndex : 0,
    timestamp: over.timestamp ?? '2026-12-16T13:20:00.000000Z',
    block_number: 72526640,
    type: 'token_transfer',
    method: 'method' in over ? over.method : 'transfer',
    total: { value: 'value' in over ? over.value : '20000000', decimals: 'decimals' in over ? over.decimals : '6' },
    token: over.token ?? { address_hash: TOKEN_A, name: 'Test Dollar', symbol: 'symbol' in over ? over.symbol : 'TUSD', decimals: '6', type: over.tokenType ?? 'ERC-20' },
    from: party(over.from ?? OTHER),
    to: party(over.to ?? WALLET),
  }
}
