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

/**
 * A finding produced by Acuaduto's own token inspection engine.
 * Findings describe observable evidence, not a guarantee that a token is safe or fraudulent.
 */
/** Networks where a token contract can be checked. */
export const TOKEN_CHECK_NETWORKS = ['base', 'ethereum', 'arbitrum', 'polygon'] as const
export type TokenCheckNetwork = (typeof TOKEN_CHECK_NETWORKS)[number]

export interface TokenSecurityFinding {
  /** Stable identifier used by the application to interpret and translate this finding. */
  code: string
  severity: 'info' | 'warning' | 'critical'
  /** Short explanation suitable for display in the interface. */
  title: string
  /** Additional context explaining the evidence and its limitations. */
  detail: string
}

/**
 * Summary of the checks performed on a token.
 * "recognized" means the engine could identify the token; it does not mean the token is safe or audited.
 * An absent security field means that no assessment is available.
 */
export interface TokenSecuritySummary {
  status: 'recognized' | 'unrecognized' | 'suspicious' | 'inconclusive'
  /** ISO 8601 timestamp of the assessment. */
  checkedAt: string
  findings: TokenSecurityFinding[]
}

export interface NativeToken {
  /** The native identity of the asset: a token contract, a mint, a coin type, a policy and asset name. */
  id: string
  symbol: string | null
  name: string | null
  raw: string
  decimals: number | null
  explorerUrl: string | null
  /** Optional assessment from Acuaduto's own inspection engine. Not a guarantee of safety. */
  security?: TokenSecuritySummary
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

export type NetworkSectionName = 'balance' | 'tokens' | 'activity' | 'nfts'
/** The sections the generic network reader serves. NFTs have their own reader. */
export type ReaderSection = Exclude<NetworkSectionName, 'nfts'>

export interface NetworkSectionResponse<T> {
  network: { key: string; scope: string; family: NetworkFamily }
  /** The address in its native, normalised form. */
  address: string
  section: NetworkSectionName
  generatedAt: string
  result: NSection<T>
}

export type TokensPage = { items: NativeToken[]; nextCursor: string | null }

/**
 * A non-fungible token an address holds, in the network's own terms. It carries no price and no image: no free source gives a
 * reliable value for NFTs, so they are listed and counted but never added to a total, and remote pictures are not loaded.
 */
export interface NativeNft {
  /** The token's own identity: the NFT address on TON, contract and token id on NEAR. */
  id: string
  collectionId: string | null
  collectionName: string | null
  tokenId: string
  name: string | null
  /** What the source says about the token: "verified" is the source's own flag, "unverified" is not a warning of fraud, only the lack of a flag. */
  trust: 'verified' | 'unverified' | 'unknown'
  explorerUrl: string | null
}

/** One collection of an address (a contract), with how many tokens the address holds in it and how many of them are listed. */
export interface NftCollectionInfo {
  id: string
  name: string | null
  /** Tokens the address holds in this collection, when the source can say. */
  count: number | null
  shown: number
  /** False when the collection's contract could not be read: its tokens are unknown, which is not the same as none. */
  readable: boolean
}

export interface NftsPage {
  items: NativeNft[]
  nextCursor: string | null
  /** What these items are and are not, in English. */
  coverage: string
  collections?: NftCollectionInfo[]
  /** Tokens the source itself flags as scam and that are left out of the list. */
  hidden?: number
}

