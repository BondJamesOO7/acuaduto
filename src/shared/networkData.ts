import type { SuiView } from './sui.js'
import type { NetworkFamily } from './networks.js'
import type { ErrorCode } from './wallet.js'

/**
 * What the network reader returns, for every family. Records keep the identifiers of their own network (a transaction hash, a
 * Solana signature, a Sui digest, a Cardano transaction hash). Nothing is converted between families, and every answer carries the
 * network it was read from. A source that failed is an error section, never an empty one.
 */
export type NSection<T> =
  | { status: 'ok'; data: T }
  | { status: 'error'; error: { code: ErrorCode } }
  /** This network or source does not offer it. It says so, and says why. */
  | { status: 'unsupported'; reason: string }

export interface NativeAmount {
  raw: string
  decimals: number
  symbol: string
}

export interface NativeToken {
  /** The native identity of the asset: a token contract, a mint, a coin type, a policy and asset name. */
  id: string
  symbol: string | null
  name: string | null
  raw: string
  decimals: number | null
  explorerUrl: string | null
}

export interface NativeActivity {
  family: NetworkFamily
  /** The native identifier: transaction hash, signature or digest. */
  id: string
  /** What the record is, in the network's own terms. */
  kind: 'transaction'
  timestamp: string | null
  status: 'success' | 'failed' | 'unknown'
  from: string | null
  to: string | null
  value: NativeAmount | null
  /** Only when the source decoded it (EVM indexers). */
  method: string | null
  /** The position in the chain: block, slot, checkpoint or block height. */
  position: { label: 'block' | 'slot' | 'checkpoint' | 'block height'; value: number } | null
  explorerUrl: string | null
  /** Only for Sui: what the transaction shows about the address, read by fixed rules from the fields the service returns. */
  sui?: SuiView
}

export interface ActivityPage {
  items: NativeActivity[]
  nextCursor: string | null
  /** What these items are and are not, in English. */
  coverage: string
}

export type NetworkSectionName = 'balance' | 'tokens' | 'activity'

export interface NetworkSectionResponse<T> {
  network: { key: string; scope: string; family: NetworkFamily }
  /** The address in its native, normalised form. */
  address: string
  section: NetworkSectionName
  generatedAt: string
  result: NSection<T>
}

export type TokensPage = { items: NativeToken[]; nextCursor: string | null }
