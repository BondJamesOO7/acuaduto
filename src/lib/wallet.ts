import { useAccount } from 'wagmi'
import { chainById } from '@/chains/registry'

/** The connected wallet, read only. The product never asks the wallet to sign a transaction. */
export function useWallet() {
  const { address, isConnected, chainId } = useAccount()
  const known = chainById(chainId)
  return {
    address,
    isConnected,
    chainId,
    /** The registry entry of the network the wallet is on, or undefined when it is on a network the product does not know. */
    chain: known,
  }
}
