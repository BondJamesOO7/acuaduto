import type { TokenSecuritySummary } from '../../src/shared/networkData.js'

/** Network identifier used by the Acuaduto network registry. */
export type TokenSecurityNetwork = string

/** Minimal RPC interface required by EVM inspection engines. */
export interface TokenSecurityRpc {
  request(method: string, params: unknown[]): Promise<unknown>
}

/** A network-specific analyzer for a token or digital asset. */
export interface TokenSecurityAnalyzer {
  /**
   * Inspects an asset using the rules and data sources appropriate
   * for the network's blockchain architecture.
   */
  inspect(
    network: TokenSecurityNetwork,
    assetId: string,
    now: () => Date,
  ): Promise<TokenSecuritySummary>

  /** Normalizes identifiers according to the network's conventions. */
  normalizeAssetId?(assetId: string): string

  /** Validates identifiers before any inspection is attempted. */
  isValidAssetId?(assetId: string): boolean
}

export interface TokenSecurityRequest {
  network: TokenSecurityNetwork
  assets: string[]
}

export interface TokenSecurityResult {
  assetId: string
  security: TokenSecuritySummary
}

export interface TokenSecurityResponse {
  network: TokenSecurityNetwork
  results: TokenSecurityResult[]
  generatedAt: string
}
