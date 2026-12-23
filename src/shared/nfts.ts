import type { NetworkDef } from './networks.js'

/**
 * Which networks list NFTs, and from what. Only networks with a source that was read with real data are here; the others say, in
 * words, that nothing is read for them. No NFT has a price anywhere in the product: there is no free source of reliable NFT values.
 */
export interface NftSupport {
  state: 'available' | 'limited' | 'unavailable'
  source: string
  /** What is missing or limited, in English (translated by the screens). */
  note: string
}

const NONE: NftSupport = { state: 'unavailable', source: '', note: 'No free source of NFTs was adopted for this network yet.' }

const SUPPORT: Record<string, NftSupport> = {
  ton: { state: 'limited', source: 'tonapi', note: 'NFTs the account owns, 25 per page, as TonAPI lists them. Items TonAPI flags as scam are left out. No pictures are loaded and no value is given.' },
  near: { state: 'limited', source: 'fastnear', note: 'Collections found by FastNEAR and read from each collection contract: how many tokens the account holds and up to 5 of them. Contracts that do not follow the standard cannot be read. No pictures are loaded and no value is given.' },
}

export const nftSupport = (net: NetworkDef): NftSupport => SUPPORT[net.key] ?? NONE
export const hasNfts = (net: NetworkDef): boolean => nftSupport(net).state !== 'unavailable'
