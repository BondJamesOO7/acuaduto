import { useSyncExternalStore } from 'react'
import { NETWORKS, familyOfAddress, networkByKey, parseNetworkAddress, type NetworkFamily } from '@/shared/networks'
import type { SavedWallet } from './model'

/**
 * The public addresses a person follows, from a connected wallet or typed in. They live in this browser only (an address is public,
 * and there is no sign-in or server storage): nothing is sent anywhere until the addresses are read, and clearing the browser data
 * clears the list. Nothing here asks for a connection, a signature or a key. An address is one entry whichever way it came in:
 * the same address followed twice, or connected and typed, is the same entry, and only its networks are added.
 */
const KEY = 'meridian-portfolio-v1'
export const MAX_WALLETS = 12

/** The networks an address of each family is read on by default. Test networks are offered but not on by default. */
export const DEFAULT_NETWORKS: Record<NetworkFamily, string[]> = {
  evm: ['ethereum', 'base', 'avalanche', 'bnb', 'hyperevm'],
  solana: ['solana'],
  sui: ['sui'],
  ton: ['ton'],
  tron: ['tron'],
  near: ['near'],
  cardano: ['cardano'],
}

/** The form an address is kept and compared in: EVM addresses are case-insensitive, so they are lower case. */
export const normalize = (family: NetworkFamily, address: string): string => (family === 'evm' ? address.toLowerCase() : address)

/** The networks whose query is really implemented. Nothing else is offered. */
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

/** Reads what was stored, checking every entry again: nothing stored is trusted. Entries from older versions get the defaults of the new fields. */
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
      const parsedAddress = probe ? parseNetworkAddress(probe, w.address) : null
      const address = parsedAddress ? normalize(family, parsedAddress) : null
      if (!address || nets.length === 0) continue
      const id = `${family}:${address}`
      if (out.some((o) => o.id === id)) continue
      out.push({
        id,
        label: w.label.slice(0, 40) || 'Wallet',
        origin: w.origin === 'connected' ? 'connected' : 'manual',
        included: w.included !== false,
        family,
        address,
        networks: [...new Set(nets)],
        addedAt: typeof w.addedAt === 'string' ? w.addedAt : new Date(0).toISOString(),
      })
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

export type AddFailure = 'invalid-address' | 'wrong-network' | 'already-followed' | 'limit' | 'no-network'
export type AddResult = { ok: true; wallet: SavedWallet; /** The address was already followed and only these networks were added. */ merged: string[] } | { ok: false; reason: AddFailure }

/** Why an address cannot be read on a network, in the terms of that network's own format. */
export function addressProblem(networkKey: string, text: string): 'invalid-address' | 'wrong-network' | null {
  const net = networkByKey(networkKey)
  const value = text.trim()
  if (!net || value === '') return 'invalid-address'
  if (parseNetworkAddress(net, value)) return null
  // A well-formed address of another family is a wrong network, not a typo.
  const family = familyOfAddress(value)
  return family !== null && family !== net.family ? 'wrong-network' : 'invalid-address'
}

/**
 * Follows an address. Its family is read from the address itself and never converted. The same address is one entry: following it
 * again (typed, or connected) adds only the networks it was not read on yet.
 */
export function addWallet(input: { label?: string; address: string; networks?: string[]; origin?: 'connected' | 'manual' }): AddResult {
  const text = input.address.trim()
  const family = familyOfAddress(text)
  if (!family) return { ok: false, reason: 'invalid-address' }
  const wanted = [...new Set((input.networks ?? DEFAULT_NETWORKS[family]).filter((k) => networkByKey(k)?.family === family && (networkByKey(k)?.state === 'active' || networkByKey(k)?.state === 'limited')))]
  if (wanted.length === 0) return { ok: false, reason: input.networks && input.networks.length > 0 ? 'wrong-network' : 'no-network' }
  const first = networkByKey(wanted[0] ?? '')
  const parsed = first ? parseNetworkAddress(first, text) : null
  if (!parsed) return { ok: false, reason: 'invalid-address' }
  const address = normalize(family, parsed)
  const id = `${family}:${address}`
  const existing = current.find((w) => w.id === id)
  if (existing) {
    const added = wanted.filter((k) => !existing.networks.includes(k))
    if (added.length === 0 && existing.included) return { ok: false, reason: 'already-followed' }
    const wallet: SavedWallet = { ...existing, networks: [...existing.networks, ...added], included: true, origin: existing.origin === 'manual' && input.origin === 'connected' ? 'connected' : existing.origin }
    commit(current.map((w) => (w.id === id ? wallet : w)))
    return { ok: true, wallet, merged: added }
  }
  if (current.length >= MAX_WALLETS) return { ok: false, reason: 'limit' }
  const label = (input.label ?? '').trim().slice(0, 40) || `Wallet ${current.length + 1}`
  const wallet: SavedWallet = { id, label, origin: input.origin ?? 'manual', included: true, family, address, networks: wanted, addedAt: new Date().toISOString() }
  commit([...current, wallet])
  return { ok: true, wallet, merged: [] }
}

export function removeWallet(id: string): void {
  commit(current.filter((w) => w.id !== id))
}
export function renameWallet(id: string, label: string): void {
  const clean = label.trim().slice(0, 40)
  if (clean) commit(current.map((w) => (w.id === id ? { ...w, label: clean } : w)))
}
/** Leaves an address out of the consolidated portfolio, or back in, without removing it from the list. */
export function setIncluded(id: string, included: boolean): void {
  commit(current.map((w) => (w.id === id ? { ...w, included } : w)))
}
export function setWalletNetworks(id: string, networks: string[]): void {
  commit(current.map((w) => (w.id === id ? { ...w, networks: networks.filter((k) => networkByKey(k)?.family === w.family) } : w)).filter((w) => w.networks.length > 0))
}

export const getWallets = (): SavedWallet[] => current
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l))
export const useWallets = (): SavedWallet[] => useSyncExternalStore(subscribe, () => current, () => [])

/** The addresses that count in the consolidated portfolio. */
export const includedOf = (wallets: SavedWallet[]): SavedWallet[] => wallets.filter((w) => w.included)

/** A key that changes when the set of included addresses or networks changes. History is compared only between equal keys. */
export const walletsKey = (wallets: SavedWallet[]): string => wallets.filter((w) => w.included).map((w) => `${w.id}@${[...w.networks].sort().join(',')}`).sort().join(';')

/** For tests. */
export function resetWallets(): void {
  commit([])
}
