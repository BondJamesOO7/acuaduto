import { createPublicClient, http, type PublicClient } from 'viem'
import { baseSepolia } from 'viem/chains'
import type { Address } from '../../src/shared/address.js'
import { EngineError } from './errors.js'

/** What the engine needs from the chain. A test can replace it with a fake. */
export interface RpcPort {
  getBalance(address: Address): Promise<bigint>
}

/** Only Base Sepolia, and only an endpoint chosen by the server (env var), never by a request. */
export function createRpc(options: { url: string | undefined; timeoutMs: number; client?: Pick<PublicClient, 'getBalance'> }): RpcPort {
  const client =
    options.client ??
    createPublicClient({
      chain: baseSepolia,
      transport: http(options.url, { timeout: options.timeoutMs, retryCount: 1, retryDelay: 300 }),
    })
  return {
    async getBalance(address) {
      try {
        return await client.getBalance({ address })
      } catch (error) {
        throw mapRpcError(error)
      }
    },
  }
}

export function mapRpcError(error: unknown): EngineError {
  const name = error instanceof Error ? error.name : ''
  const status = typeof error === 'object' && error !== null && 'status' in error ? Number(error.status) : NaN
  if (name === 'TimeoutError' || name === 'AbortError') return new EngineError('provider_timeout')
  if (status === 429) return new EngineError('provider_rate_limited', 429)
  if (status === 401 || status === 403) return new EngineError('provider_blocked', status)
  return new EngineError('provider_unavailable')
}
