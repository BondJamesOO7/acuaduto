import { createConfig, http } from 'wagmi'
import { injected } from 'wagmi/connectors'
import type { Chain } from 'viem'
import { activeChains, primaryChain } from '@/chains/registry'
import { ENV } from './env'

const active = activeChains()
const primary = primaryChain()
const chains = [primary.chain, ...active.filter((c) => c.key !== primary.key).flatMap((c) => (c.chain ? [c.chain] : []))] as [Chain, ...Chain[]]

/** Wallet connection. It follows the chain registry, so a new active chain shows up here with no other change. */
export const wagmiConfig = createConfig({
  chains,
  connectors: [injected()],
  transports: Object.fromEntries(
    active.flatMap((entry) => (entry.chain ? [[entry.chain.id, http(ENV.rpcUrls[entry.key])]] : [])),
  ),
})
