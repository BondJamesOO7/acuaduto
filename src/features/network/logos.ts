import avalanche from '@/assets/networks/avalanche.svg'
import base from '@/assets/networks/base.svg'
import bnb from '@/assets/networks/bnb.svg'
import cardano from '@/assets/networks/cardano.svg'
import ethereum from '@/assets/networks/ethereum.svg'
import hyperevm from '@/assets/networks/hyperevm.svg'
import solana from '@/assets/networks/solana.svg'
import sui from '@/assets/networks/sui.svg'

/**
 * The identity mark of each network: its own logo, from the open web3icons set (MIT). A testnet uses the mark of its chain and
 * says "testnet" beside it. There is no generic "EVM" logo: EVM is shown as a technical family tag, not as an identity.
 */
export const NETWORK_LOGOS: Record<string, string> = {
  'base-sepolia': base,
  base,
  'ethereum-sepolia': ethereum,
  ethereum,
  avalanche,
  bnb,
  hyperevm,
  solana,
  sui,
  cardano,
}
