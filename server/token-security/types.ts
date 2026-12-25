import type { TokenSecuritySummary } from '../../src/shared/networkData.js'

/** V1 inspection is restricted to these two EVM mainnets. */
export type TokenSecurityNetwork = 'base' | 'ethereum'

/** Minimal RPC interface required by the inspection engine. */
export interface TokenSecurityRpc {
  request(method: string, params: unknown[]): Promise<unknown>
}

export interface TokenSecurityRequest {
  network: TokenSecurityNetwork
  contracts: string[]
}

export interface TokenSecurityResult {
  contract: string
  security: TokenSecuritySummary
}

export interface TokenSecurityResponse {
  network: TokenSecurityNetwork
  results: TokenSecurityResult[]
  generatedAt: string
}
