import { useSyncExternalStore } from 'react'
import { NETWORKS, familyOfAddress, networkByKey, parseNetworkAddress, type NetworkFamily } from '@/shared/networks'
import type { SavedWallet } from './model'

/**
 * The public addresses a person follows. They live in this browser only (an address is public, and there is no sign-in or server
 * storage): nothing is sent anywhere until the addresses are read, and clearing the browser data clears the list. Nothing here asks
 * for a connection, a signature or a key.
 */
const KEY = 'meridian-portfolio-v1'
export const MAX_WALLETS = 12

/** The networks an address of each family is read on by default. Test networks are offered but not on by default. */
export const DEFAULT_NETWORKS: Record<NetworkFamily, string[]> = {
  evm: ['ethereum', 'base', 'avalanche', 'bnb', 'hyperevm'],
  solana: ['solana'],
  sui: ['sui'],
  cardano: ['cardano'],
}

/** The form an address is kept and compared in: EVM addresses are case-insensitive, so they are lower case. */
export const normalize = (family: NetworkFamily, address: string): string => (family === 'evm' ? address.toLowerCase() : address)

export const networksOfFamily = (family: NetworkFamily): string[] => NETWORKS.filter((n) => n.family === family && (n.state === 'active' || n.state === 'limited')).map((n) => n.key)

let current: SavedWallet[] = load()
const listeners = new Set<() => void>()

function load(): SavedWallet[] {
  try {
    return parseWallets(typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY))
  } catch {
    return []
  }
}

/** Reads what was stored, checking every entry again: nothing stored is trusted. */
export function parseWallets(raw: string | null): SavedWallet[] {
  try {
    if (!raw) return []
    const parsed = JSON.parse(raw) as { wallets?: unknown }
    if (!parsed || !Array.isArray(parsed.wallets)) return []
    const out: SavedWallet[] = []
    for (const w of parsed.wallets as Array<Partial<SavedWallet>>) {
      if (typeof w !== 'object' || w === null) continue
      const family = w.family
      if (!family || !(family in DEFAULT_NETWORKS) || typeof w.address !== 'string' || typeof w.label !== 'string' || !Array.isArray(w.networks)) continue
      const nets = w.networks.filter((k): k is string => typeof k === 'string' && networkByKey(k)?.family === family)
      const probe = nets[0] ? networkByKey(nets[0]) : null
      const parsed = probe ? parseNetworkAddress(probe, w.address) : null
      const address = parsed ? normalize(family, parsed) : null
      if (!address || nets.length === 0) continue
      const id = `${family}:${address}`
      if (out.some((o) => o.id === id)) continue
      out.push({ id, label: w.label.slice(0, 40) || 'Wallet', family, address, networks: [...new Set(nets)], addedAt: typeof w.addedAt === 'string' ? w.addedAt : new Date(0).toISOString() })
    }
    return out.slice(0, MAX_WALLETS)
  } catch {
    return []
  }
}

function commit(next: SavedWallet[]): void {
  current = next
  try {
    localStorage.setItem(KEY, JSON.stringify({ wallets: next }))
  } catch {
    // storage unavailable: the list then lasts until the page is reloaded
  }
  for (const l of listeners) l()
}

export type AddResult = { ok: true; wallet: SavedWallet } | { ok: false; reason: 'invalid-address' | 'duplicate' | 'limit' | 'no-network' }

/** Adds an address. Its family is read from the address itself and never converted. The same address is not added twice. */
export function addWallet(input: { label?: string; address: string; networks?: string[] }): AddResult {
  const text = input.address.trim()
  const family = familyOfAddress(text)
  if (!family) return { ok: false, reason: 'invalid-address' }
  const wanted = (input.networks ?? DEFAULT_NETWORKS[family]).filter((k) => networkByKey(k)?.family === family && (networkByKey(k)?.state === 'active' || networkByKey(k)?.state === 'limited'))
  const first = wanted[0] ? networkByKey(wanted[0]) : networkByKey(DEFAULT_NETWORKS[family][0] ?? '')
  const parsed = first ? parseNetworkAddress(first, text) : null
  if (!parsed) return { ok: false, reason: 'invalid-address' }
  const address = normalize(family, parsed)
  if (wanted.length === 0) return { ok: false, reason: 'no-network' }
  const id = `${family}:${address}`
  if (current.some((w) => w.id === id)) return { ok: false, reason: 'duplicate' }
  if (current.length >= MAX_WALLETS) return { ok: false, reason: 'limit' }
  const label = (input.label ?? '').trim().slice(0, 40) || `Wallet ${current.length + 1}`
  const wallet: SavedWallet = { id, label, family, address, networks: [...new Set(wanted)], addedAt: new Date().toISOString() }
  commit([...current, wallet])
  return { ok: true, wallet }
}

export function removeWallet(id: string): void {
  commit(current.filter((w) => w.id !== id))
}
export function renameWallet(id: string, label: string): void {
  const clean = label.trim().slice(0, 40)
  if (clean) commit(current.map((w) => (w.id === id ? { ...w, label: clean } : w)))
}
export function setWalletNetworks(id: string, networks: string[]): void {
  commit(current.map((w) => (w.id === id ? { ...w, networks: networks.filter((k) => networkByKey(k)?.family === w.family) } : w)).filter((w) => w.networks.length > 0))
}

export const getWallets = (): SavedWallet[] => current
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l))
export const useWallets = (): SavedWallet[] => useSyncExternalStore(subscribe, () => current, () => [])

/** A key that changes when the set of followed addresses or networks changes. History is compared only between equal keys. */
export const walletsKey = (wallets: SavedWallet[]): string => wallets.map((w) => `${w.id}@${[...w.networks].sort().join(',')}`).sort().join(';')

/** For tests. */
export function resetWallets(): void {
  commit([])
}
