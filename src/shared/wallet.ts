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
  | { status: 'ok'; source: SourceId; fetchedAt: string; cached: boolean; data: T }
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

export interface ActivityItem {
  /** Unique in a list: the transaction hash, or hash plus log index for a token transfer. */
  id: string
  hash: string
  /** ISO 8601 time, or null for a pending transaction. */
  timestamp: string | null
  blockNumber: number | null
  from: Address | null
  to: Address | null
  direction: TxDirection
  kind: TxKind
  status: TxStatus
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
