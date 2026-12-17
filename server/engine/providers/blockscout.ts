import type { Address } from '../../../src/shared/address.js'
import type { CursorParams } from '../cursor.js'
import { Semaphore } from '../limits.js'
import { EngineError } from '../errors.js'
import { fetchJson } from '../http.js'
import { withRetry, type RetryPolicy } from '../retry.js'

/**
 * The Blockscout explorer API, used for what plain RPC cannot do: the tokens an address holds, and its transactions and
 * token transfers. The adapter only builds URLs and returns the provider's JSON. It does not interpret it: the normalizers do.
 *
 * Hosts are fixed here. Without a key it calls the public Base Sepolia instance. With BLOCKSCOUT_API_KEY it calls the
 * central API, which Blockscout documents for Base Sepolia (that path is not tested here, because it needs a key).
 */
export interface BlockscoutPort {
  listTokens(address: Address, cursor: CursorParams | null): Promise<unknown>
  listTransactions(address: Address, cursor: CursorParams | null): Promise<unknown>
  listTokenTransfers(address: Address, cursor: CursorParams | null): Promise<unknown>
}

export const BLOCKSCOUT_PUBLIC = 'https://base-sepolia.blockscout.com/api/v2'
export const BLOCKSCOUT_CENTRAL = 'https://api.blockscout.com/84532/api/v2'
const ALLOWED_HOSTS = ['base-sepolia.blockscout.com', 'api.blockscout.com'] as const

export interface BlockscoutOptions {
  apiKey?: string
  timeoutMs: number
  fetchImpl?: typeof fetch
  /** At most this many provider calls at the same time per server instance. */
  concurrency?: number
  /** Overrides of the retry policy (tests pass a no-wait sleep). */
  retry?: Partial<RetryPolicy>
}

export function createBlockscout(options: BlockscoutOptions): BlockscoutPort {
  const base = options.apiKey ? BLOCKSCOUT_CENTRAL : BLOCKSCOUT_PUBLIC
  const gate = new Semaphore(options.concurrency ?? 3)

  async function get(path: string, params: Record<string, string | number>): Promise<unknown> {
    const url = new URL(`${base}${path}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))
    if (options.apiKey) url.searchParams.set('apikey', options.apiKey)
    try {
      // The retry loop is outside the gate, so a waiting retry does not hold a slot other requests need.
      return await withRetry(
        () => gate.run(() => fetchJson(url, { allowedHosts: ALLOWED_HOSTS, timeoutMs: options.timeoutMs, fetchImpl: options.fetchImpl, headers: { 'user-agent': 'meridian-web3/0.1' } })),
        options.retry,
      )
    } catch (error) {
      // An address the indexer has never seen can answer 404. That is an empty wallet, not a failure.
      if (error instanceof EngineError && error.detail === 404) return { items: [], next_page_params: null }
      throw error
    }
  }

  return {
    listTokens: (address, cursor) => get(`/addresses/${address}/tokens`, { type: 'ERC-20', ...cursor }),
    listTransactions: (address, cursor) => get(`/addresses/${address}/transactions`, { ...cursor }),
    listTokenTransfers: (address, cursor) => get(`/addresses/${address}/token-transfers`, { type: 'ERC-20', ...cursor }),
  }
}
