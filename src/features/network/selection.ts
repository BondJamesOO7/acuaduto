import { useSyncExternalStore } from 'react'
import { useWallet, type NetworkState } from '@/lib/wallet'
import { PRIMARY_NETWORK, networkByKey, parseNetworkAddress, type NetworkDef } from '@/shared/networks'
import type { Address } from '@/shared/wallet'

/**
 * The address and network the whole product is looking at. By default it is the connected wallet on Base Sepolia. A person can
 * instead look up any PUBLIC address on a network, read only: no connection, no signature, nothing asked. The choice is shared by
 * every module, kept for the browser session (an address is public), and always names its network.
 */
export interface Lookup {
  network: string
  address: string
}

const KEY = 'meridian-lookup'
let current: Lookup | null = read()
const listeners = new Set<() => void>()

function read(): Lookup | null {
  try {
    const raw = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as Partial<Lookup>
    const net = networkByKey(v.network)
    const address = net ? parseNetworkAddress(net, v.address) : null
    return net && address && (net.state === 'active' || net.state === 'limited') ? { network: net.key, address } : null
  } catch {
    return null
  }
}

export function setLookup(next: Lookup | null): void {
  current = next
  try {
    if (next) sessionStorage.setItem(KEY, JSON.stringify(next))
    else sessionStorage.removeItem(KEY)
  } catch {
    // storage unavailable: the choice then lasts until reload
  }
  for (const l of listeners) l()
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l))

/**
 * A network page can ask the lookup form to open on its network ("inspect an address on this network"). The intent only carries the
 * network, never an address, and is cleared once the form is used or closed.
 */
let intent: string | null = null
export function requestLookup(networkKey: string): void {
  intent = networkByKey(networkKey) ? networkKey : null
  for (const l of listeners) l()
}
export function clearLookupIntent(): void {
  if (intent === null) return
  intent = null
  for (const l of listeners) l()
}
/** The network a page asked the lookup form to open on, or null. For tests and for the form. */
export const peekLookupIntent = (): string | null => intent
export const useLookupIntent = (): string | null => useSyncExternalStore(subscribe, () => intent, () => null)
export const useLookup = (): Lookup | null => useSyncExternalStore(subscribe, () => current, () => null)

export interface Selection {
  source: 'connected' | 'lookup'
  network: NetworkDef
  /** The address being read, in its native form. Null when nothing is selected (no wallet, no lookup). */
  address: string | null
}

/** What every module reads to know what it is showing. */
export function useSelection(): Selection {
  const lookup = useLookup()
  const wallet = useWallet()
  if (lookup) return { source: 'lookup', network: networkByKey(lookup.network) ?? (networkByKey(PRIMARY_NETWORK) as NetworkDef), address: lookup.address }
  return { source: 'connected', network: networkByKey(PRIMARY_NETWORK) as NetworkDef, address: wallet.address ?? null }
}

/**
 * The same shape as `useWallet`, for the screens that read Base Sepolia through the wallet engine and the analysis. When a public
 * address on Base Sepolia is being looked up, the connected wallet and its network are ignored: the lookup is what is shown.
 */
export function useTarget(): { address: Address | undefined; isConnected: boolean; chainId: number | undefined; network: NetworkState } {
  const lookup = useLookup()
  const wallet = useWallet()
  if (lookup && lookup.network === PRIMARY_NETWORK) return { address: lookup.address as Address, isConnected: true, chainId: 84532, network: 'supported' }
  return { address: wallet.address, isConnected: wallet.isConnected, chainId: wallet.chainId, network: wallet.network }
}
