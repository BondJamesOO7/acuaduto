import { useAccount } from 'wagmi'
import { activeChainById } from '@/chains/registry'
import { SUPPORTED_CHAIN } from '@/shared/wallet'

/** Where the connected wallet stands against the one network Meridian reads. */
export type NetworkState = 'none' | 'unknown' | 'supported' | 'unsupported'

export function networkStateOf(isConnected: boolean, chainId: number | undefined): NetworkState {
  if (!isConnected) return 'none'
  if (chainId === undefined) return 'unknown'
  return chainId === SUPPORTED_CHAIN.id ? 'supported' : 'unsupported'
}

/** The connected wallet, read only. The product never asks the wallet to sign a transaction. */
export function useWallet() {
  const { address, isConnected, chainId } = useAccount()
  return {
    address,
    isConnected,
    chainId,
    /** The registry entry of the network the wallet is on, when it is a network the app reads. Undefined otherwise. */
    chain: activeChainById(chainId),
    network: networkStateOf(isConnected, chainId),
  }
}
