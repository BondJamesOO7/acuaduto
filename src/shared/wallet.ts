/**
 * The contract between the Meridian API and the app: the shapes of every wallet response. The server builds them from
 * provider data after validating it, and the frontend only reads them. Nothing here depends on a provider.
 *
 * Money rules: amounts are raw integer strings plus decimals. There is no price, no fiat value and no total, because
 * Base Sepolia assets have no market value.
 */
import type { Address } from './address.js'

export type { Address }

export const SUPPORTED_CHAIN = {
  key: 'base-sepolia',
  id: 84532,
  name: 'Base Sepolia',
  explorerUrl: 'https://sepolia.basescan.org',
} as const

export type SourceId = 'rpc' | 'blockscout'

export type ErrorCode =
  | 'invalid_address'
  | 'unsupported_chain'
  | 'invalid_parameter'
  | 'method_not_allowed'
  | 'rate_limited'
  | 'provider_timeout'
  | 'provider_rate_limited'
  | 'provider_blocked'
  | 'provider_unavailable'
  | 'provider_bad_response'
  | 'provider_disabled'
  | 'internal_error'

export interface SectionError {
  code: ErrorCode
  /** A message that is safe to show to a person. Never a stack trace, a URL with a key or a provider body. */
  message: string
}

/** One piece of the overview (balance, tokens, activity). Each one can succeed or fail on its own. */
export type Section<T> =
  | {
      status: 'ok'
      source: SourceId
      /** When the data was read from the source. For stale data this is the time of the last successful reading. */
      fetchedAt: string
      cached: boolean
      data: T
      /** Set when the latest attempt to update failed and `data` is the last good reading, so it may be out of date. */
      stale?: SectionError
    }
  | { status: 'error'; source: SourceId; fetchedAt: string; cached: boolean; error: SectionError }

export interface NativeBalance {
  symbol: 'ETH'
  decimals: 18
  /** Wei, as a string of digits. */
  raw: string
  /** Exact decimal text, for example "0.5". */
  formatted: string
  blockNumber?: string
}

export type TokenFlag = 'missing-metadata' | 'possible-spam'

export interface TokenHolding {
  standard: 'ERC-20'
  contract: Address
  name: string | null
  symbol: string | null
  /** Null when the provider did not give valid decimals. Then no amount text is made. */
  decimals: number | null
  raw: string
  formatted: string | null
  /** An https image URL, or null. Always untrusted content. */
  logoUrl: string | null
  flags: TokenFlag[]
}

export interface TokensData {
  items: TokenHolding[]
  /** Provider rows that were dropped because they were malformed or duplicated. */
  dropped: number
  /** True when every token is listed. False when more pages exist (use nextCursor) . */
  complete: boolean
  nextCursor: string | null
}

export type TxDirection = 'incoming' | 'outgoing' | 'self' | 'other'
export type TxKind = 'native-transfer' | 'token-transfer' | 'contract-call' | 'contract-creation' | 'unknown'
export type TxStatus = 'success' | 'failed' | 'pending' | 'unknown'

export interface ActivityAsset {
  type: 'native' | 'token'
  symbol: string | null
  contract?: Address
  decimals: number | null
  raw: string
  formatted: string | null
}

/** From the decoded input of a call to approve(): who may spend, and an amount or a token id. Reported by the indexer. */
export interface ApprovalInfo {
  spender: Address
  /** "amount" for an allowance (ERC-20 style), "token-id" when the second parameter is named tokenId (NFT style). */
  kind: 'amount' | 'token-id'
  raw: string
}

export interface ActivityItem {
  /** Unique in a list: the transaction hash, or hash plus log index for a token transfer. */
  id: string
  hash: string
  /** The log index of the transfer event inside its transaction. Null for a transaction row. */
  logIndex: number | null
  /** ISO 8601 time, or null for a pending transaction. */
  timestamp: string | null
  blockNumber: number | null
  from: Address | null
  to: Address | null
  direction: TxDirection
  kind: TxKind
  status: TxStatus
  /** "indexer": the status was reported for the transaction. "event": deduced because a transfer event exists (events are only recorded for successful transactions). */
  statusBasis: 'indexer' | 'event'
  /** The indexer's own note for a transaction that did not succeed (its "result"). Untrusted text. */
  statusDetail: string | null
  /**
   * The native value (wei, digits) the source reported for a transaction row, "0" included. Null for transfer rows, which
   * carry no such field. A reported zero and a value that was not reported are different things.
   */
  valueRaw: string | null
  /** Only for a call to approve(), when the indexer decoded its input. */
  approval?: ApprovalInfo
  asset: ActivityAsset | null
  /** Decoded method name when the indexer knows it (for example "transfer"). Untrusted text. */
  method: string | null
  explorerUrl: string
}

export interface ActivityData {
  items: ActivityItem[]
  dropped: number
  /** Always false when more history exists. Indexed history may also be behind the chain head. */
  complete: boolean
  nextCursor: string | null
  /** Which part of the history could not be loaded, when the other part could. */
  warnings: SectionError[]
}

export interface WalletOverview {
  chain: { key: typeof SUPPORTED_CHAIN.key; id: typeof SUPPORTED_CHAIN.id; name: typeof SUPPORTED_CHAIN.name }
  address: Address
  generatedAt: string
  nativeBalance: Section<NativeBalance>
  tokens: Section<TokensData>
  activity: Section<ActivityData>
  notes: { testnet: true; noPrices: true; historyMayBeIncomplete: true }
}

export interface ApiErrorBody {
  error: SectionError & { sections?: Record<string, SectionError | null> }
}
