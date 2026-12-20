import { useSyncExternalStore } from 'react'
import type { NativeAmount, NativeToken } from '@/shared/networkData'
import type { PositionsData } from '@/shared/portfolioData'
import { networkByKey } from '@/shared/networks'
import type { Read, SavedWallet, WalletNetworkInput } from './model'

/**
 * The last good reading of every address on every network it is followed on, with the time it was read and what the latest
 * attempt did. A failed refresh never replaces a good reading and never turns a balance into zero: the old data stays, marked
 * with its own time and the failure. Kept in this browser, so it survives a reload; nothing here leaves the browser.
 */
const KEY = 'meridian-reads-v1'
export type TokensValue = { items: NativeToken[]; more: boolean }

export interface Slot<T> {
  /** False when the network has no source for this section at all. */
  supported: boolean
  data: T | null
  /** When `data` was read. */
  at: string | null
  /** What the latest attempt did. */
  attempt: { at: string; ok: boolean; code: string | null } | null
}
export interface PairReads {
  balance: Slot<NativeAmount>
  tokens: Slot<TokensValue>
  positions: Slot<PositionsData>
}
export type ReadsMap = Record<string, PairReads>

export const pairKey = (walletId: string, networkKey: string): string => `${walletId}|${networkKey}`
const emptySlot = <T,>(): Slot<T> => ({ supported: true, data: null, at: null, attempt: null })
export const emptyPair = (): PairReads => ({ balance: emptySlot(), tokens: emptySlot(), positions: emptySlot() })

function mergeSlot<T>(slot: Slot<T>, read: Read<T>, at: string): Slot<T> {
  if (read.status === 'ok') return { supported: true, data: read.data, at, attempt: { at, ok: true, code: null } }
  if (read.status === 'error') return { ...slot, supported: true, attempt: { at, ok: false, code: read.code } }
  if (read.status === 'unsupported') return { supported: false, data: null, at: null, attempt: null }
  return slot
}

/** Records the outcome of one read of one address on one network. A failure keeps the last good data. */
export function applyResult(map: ReadsMap, input: WalletNetworkInput, at: string): ReadsMap {
  const key = pairKey(input.walletId, input.networkKey)
  const prev = map[key] ?? emptyPair()
  return { ...map, [key]: { balance: mergeSlot(prev.balance, input.balance, at), tokens: mergeSlot(prev.tokens, input.tokens, at), positions: mergeSlot(prev.positions, input.positions, at) } }
}

function readOf<T>(s: Slot<T>): Read<T> {
  if (!s.supported) return { status: 'unsupported', reason: 'none' }
  if (s.data !== null && s.at !== null) return s.attempt && !s.attempt.ok ? { status: 'ok', data: s.data, stale: { at: s.at, code: s.attempt.code ?? 'provider_unavailable' } } : { status: 'ok', data: s.data }
  if (s.attempt && !s.attempt.ok) return { status: 'error', code: s.attempt.code ?? 'provider_unavailable' }
  return { status: 'skipped' }
}

/** The reads of the followed addresses, in the shape the consolidation takes. Only included addresses, only the networks they are followed on. */
export function inputsFor(wallets: SavedWallet[], map: ReadsMap): WalletNetworkInput[] {
  const out: WalletNetworkInput[] = []
  for (const w of wallets) {
    if (!w.included) continue
    for (const k of w.networks) {
      const p = map[pairKey(w.id, k)]
      if (!p) continue
      out.push({ walletId: w.id, networkKey: k, balance: readOf(p.balance), tokens: readOf(p.tokens), positions: readOf(p.positions) })
    }
  }
  return out
}

/** The newest and the oldest time of the data in use. The oldest is what a failed refresh leaves behind. */
export function timesOf(wallets: SavedWallet[], map: ReadsMap): { newest: string | null; oldest: string | null } {
  const all: string[] = []
  for (const w of wallets) {
    if (!w.included) continue
    for (const k of w.networks) {
      const p = map[pairKey(w.id, k)]
      if (p) for (const s of [p.balance.at, p.tokens.at, p.positions.at]) if (s) all.push(s)
    }
  }
  all.sort()
  return { newest: all[all.length - 1] ?? null, oldest: all[0] ?? null }
}

/** Drops the readings of addresses and networks that are no longer followed. */
export function prune(map: ReadsMap, wallets: SavedWallet[]): ReadsMap {
  const keep = new Set(wallets.flatMap((w) => w.networks.map((k) => pairKey(w.id, k))))
  const next: ReadsMap = {}
  for (const [k, v] of Object.entries(map)) if (keep.has(k)) next[k] = v
  return next
}

// ----------------------------------------------------------------------------------------------------------------- storage

const digits = (v: unknown): v is string => typeof v === 'string' && /^\d{1,80}$/.test(v)
const iso = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))
function validSlot(s: unknown, check: (d: unknown) => boolean): s is Slot<unknown> {
  if (typeof s !== 'object' || s === null) return false
  const o = s as Partial<Slot<unknown>>
  if (typeof o.supported !== 'boolean') return false
  if (o.data !== null && o.data !== undefined && !check(o.data)) return false
  if (o.data && !iso(o.at)) return false
  const a = o.attempt
  return a === null || a === undefined || (typeof a === 'object' && iso(a.at) && typeof a.ok === 'boolean')
}
const okBalance = (d: unknown) => typeof d === 'object' && d !== null && digits((d as NativeAmount).raw) && Number.isInteger((d as NativeAmount).decimals)
const okTokens = (d: unknown) => typeof d === 'object' && d !== null && Array.isArray((d as TokensValue).items) && (d as TokensValue).items.every((t) => typeof t?.id === 'string' && digits(t.raw))
const okPositions = (d: unknown) => typeof d === 'object' && d !== null && Array.isArray((d as PositionsData).positions) && (d as PositionsData).positions.every((p) => typeof p?.id === 'string' && digits(p.raw))

/** Reads what was stored, checking it again. A pair that does not look right is dropped, never repaired. */
export function parseReads(raw: string | null): ReadsMap {
  try {
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    if (typeof parsed !== 'object' || parsed === null) return {}
    const out: ReadsMap = {}
    for (const [k, v] of Object.entries(parsed as Record<string, PairReads>)) {
      const [walletId, networkKey] = k.split('|')
      if (!walletId || !networkKey || !networkByKey(networkKey) || typeof v !== 'object' || v === null) continue
      if (validSlot(v.balance, okBalance) && validSlot(v.tokens, okTokens) && validSlot(v.positions, okPositions)) out[k] = v
    }
    return out
  } catch {
    return {}
  }
}

let current: ReadsMap = parseReads(typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY))
const listeners = new Set<() => void>()
export function commitReads(next: ReadsMap): void {
  current = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // too large or unavailable: the readings then last until the page is reloaded
  }
  for (const l of listeners) l()
}
export const getReads = (): ReadsMap => current
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l))
export const useReads = (): ReadsMap => useSyncExternalStore(subscribe, () => current, () => ({}))
