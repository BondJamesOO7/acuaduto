import { useSyncExternalStore } from 'react'
import type { Holding, Portfolio, ReadState } from './model'

/**
 * Snapshots of the portfolio, taken when it is read, kept in this browser. They are the only history there is: nothing is
 * reconstructed backwards, and there is no server that watches in between. The history starts at the first reading and has gaps
 * wherever nobody opened the page. Two snapshots are compared only when they describe the same set of addresses and networks.
 */
const KEY = 'meridian-snapshots-v1'
const SETTINGS_KEY = 'meridian-change-settings-v1'
const MAX = 400
export const MIN_GAP_MS = 30 * 60_000

export interface SnapshotHolding {
  networkKey: string
  assetId: string
  symbol: string | null
  category: Holding['category']
  positionKind: Holding['positionKind']
  layer: Holding['layer']
  raw: string
  decimals: number | null
  amount: number | null
  priceUsd: number | null
  valueUsd: number | null
  counted: boolean
  wallets: string[]
}

export interface Snapshot {
  at: string
  walletsKey: string
  totalUsd: number
  /** True when no read failed: only then is the total a full picture. */
  complete: boolean
  byNetwork: Record<string, number>
  holdings: Record<string, SnapshotHolding>
  /** How each read went, by wallet|network|section. */
  reads: Record<string, ReadState>
}

export function snapshotOf(p: Portfolio, key: string): Snapshot {
  const holdings: Record<string, SnapshotHolding> = {}
  for (const h of p.holdings) holdings[h.key] = { networkKey: h.networkKey, assetId: h.assetId, symbol: h.symbol, category: h.category, positionKind: h.positionKind, layer: h.layer, raw: h.raw, decimals: h.decimals, amount: h.amount, priceUsd: h.priceUsd, valueUsd: h.valueUsd, counted: h.counted, wallets: h.wallets.map((w) => w.walletId) }
  const reads: Record<string, ReadState> = {}
  for (const c of p.coverage.entries) {
    reads[`${c.walletId}|${c.networkKey}|balance`] = c.balance
    reads[`${c.walletId}|${c.networkKey}|tokens`] = c.tokens
    reads[`${c.walletId}|${c.networkKey}|positions`] = c.positions
  }
  return { at: p.generatedAt, walletsKey: key, totalUsd: p.totalUsd, complete: p.coverage.complete, byNetwork: Object.fromEntries(p.byNetwork.map((n) => [n.networkKey, n.valueUsd])), holdings, reads }
}

let current: Snapshot[] = load()
const listeners = new Set<() => void>()
function load(): Snapshot[] {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return Array.isArray(parsed) ? (parsed as Snapshot[]).filter((s) => typeof s?.at === 'string' && typeof s.walletsKey === 'string' && typeof s.totalUsd === 'number' && s.holdings && s.reads) : []
  } catch {
    return []
  }
}
function commit(next: Snapshot[]): void {
  current = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // too large or unavailable: the history then lasts until the page is reloaded
  }
  for (const l of listeners) l()
}

/** Keeps a snapshot unless the last one for the same addresses is too recent. The oldest ones are thinned, never the first. */
export function recordSnapshot(s: Snapshot, list: Snapshot[] = current, minGap = MIN_GAP_MS): Snapshot[] {
  const last = [...list].reverse().find((x) => x.walletsKey === s.walletsKey)
  if (last && Date.parse(s.at) - Date.parse(last.at) < minGap) return list
  const next = [...list, s]
  if (next.length <= MAX) return next
  const [first, ...rest] = next
  return [first, ...rest.slice(rest.length - (MAX - 1))]
}
export function saveSnapshot(s: Snapshot): void {
  const next = recordSnapshot(s)
  if (next !== current) commit(next)
}
export function clearSnapshots(): void {
  commit([])
}
const subscribe = (l: () => void) => (listeners.add(l), () => listeners.delete(l))
export const useSnapshots = (): Snapshot[] => useSyncExternalStore(subscribe, () => current, () => [])

export type Range = '24h' | '7d' | '30d' | 'max'
const RANGE_MS: Record<Exclude<Range, 'max'>, number> = { '24h': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000 }

/** The snapshots of these addresses within the range. With fewer than two, there is no history to draw yet. */
export function historyOf(list: Snapshot[], key: string, range: Range, now: number): Snapshot[] {
  const mine = list.filter((s) => s.walletsKey === key)
  return range === 'max' ? mine : mine.filter((s) => now - Date.parse(s.at) <= RANGE_MS[range])
}

// ---------------------------------------------------------------------------------------------------------------- changes

export interface ChangeSettings {
  /** A change smaller than this share of the line's value is not worth a notice. */
  minPercent: number
  /** And smaller than this many dollars (for priced lines). */
  minUsd: number
}
export const DEFAULT_SETTINGS: ChangeSettings = { minPercent: 1, minUsd: 5 }

export function loadSettings(): ChangeSettings {
  try {
    const p = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Partial<ChangeSettings> | null
    return { minPercent: typeof p?.minPercent === 'number' && p.minPercent >= 0 && p.minPercent <= 100 ? p.minPercent : DEFAULT_SETTINGS.minPercent, minUsd: typeof p?.minUsd === 'number' && p.minUsd >= 0 && p.minUsd <= 1e9 ? p.minUsd : DEFAULT_SETTINGS.minUsd }
  } catch {
    return DEFAULT_SETTINGS
  }
}
export function saveSettings(s: ChangeSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
  } catch {
    // not remembered
  }
}

export type ChangeKind = 'new-asset' | 'balance-up' | 'balance-down' | 'asset-gone' | 'lookup-failed' | 'staking-change'
export interface Change {
  kind: ChangeKind
  key: string
  networkKey: string
  symbol: string | null
  category: Holding['category']
  /** Whole units before and after, when the decimals are known. */
  before: number | null
  after: number | null
  /** The part of the value that comes from a different QUANTITY, at the earlier price. */
  quantityUsd: number | null
  /** confirmed: both readings of the places involved were complete. uncertain: a read was missing or failed, so this may not be a real movement. */
  certainty: 'confirmed' | 'uncertain'
}
export interface ChangeReport {
  comparable: boolean
  reason: 'different-addresses' | 'no-earlier' | null
  from: string | null
  to: string
  changes: Change[]
  uncertain: Change[]
  /** Why the total moved: quantity at the earlier price, price on the later quantity, assets that appeared or left, and what could not be attributed. */
  explanation: { totalDelta: number; quantity: number; price: number; appeared: number; left: number; unexplained: number }
  /** How many lines moved less than the thresholds and are not listed. */
  belowThreshold: number
}

const section = (h: SnapshotHolding): 'balance' | 'tokens' | 'positions' => (h.category === 'staking' || h.layer === 'hypercore' ? 'positions' : h.assetId === 'native' ? 'balance' : 'tokens')

/** How a place was read in a snapshot, for every wallet that held the line in either snapshot. */
function worst(reads: Record<string, ReadState>, wallets: string[], networkKey: string, sec: string): ReadState {
  let state: ReadState = 'ok'
  for (const w of wallets) {
    const r = reads[`${w}|${networkKey}|${sec}`] ?? 'skipped'
    // A stale read is last-good data, not a current one: it cannot confirm a movement either way.
    if (r === 'error' || r === 'stale' || r === 'skipped') return r === 'skipped' ? 'skipped' : 'error'
    if (r === 'limited') state = 'limited'
    // known-list: what was on the list was read completely, so for lines on that list it counts as a complete read.
    if (r === 'unsupported') state = 'unsupported'
  }
  return state
}

/**
 * What changed between two snapshots of the same addresses. A movement is reported only when the places involved were read
 * completely both times. A line that vanished while its place failed to read is "lookup failed", not an exit. The effect of
 * price is kept apart from the effect of quantity, so a price move is never described as someone moving funds.
 */
export function diffSnapshots(prev: Snapshot | null, cur: Snapshot, settings: ChangeSettings = DEFAULT_SETTINGS): ChangeReport {
  const empty = { totalDelta: 0, quantity: 0, price: 0, appeared: 0, left: 0, unexplained: 0 }
  if (!prev) return { comparable: false, reason: 'no-earlier', from: null, to: cur.at, changes: [], uncertain: [], explanation: empty, belowThreshold: 0 }
  if (prev.walletsKey !== cur.walletsKey) return { comparable: false, reason: 'different-addresses', from: prev.at, to: cur.at, changes: [], uncertain: [], explanation: empty, belowThreshold: 0 }
  const confirmed: Change[] = []
  const unsure: Change[] = []
  let below = 0
  const e = { ...empty, totalDelta: cur.totalUsd - prev.totalUsd }
  const keys = new Set([...Object.keys(prev.holdings), ...Object.keys(cur.holdings)])
  for (const key of keys) {
    const a = prev.holdings[key]
    const b = cur.holdings[key]
    const ref = b ?? a
    const base = { key, networkKey: ref.networkKey, symbol: ref.symbol, category: ref.category }
    const sec = section(ref)
    const wallets = [...new Set([...(a?.wallets ?? []), ...(b?.wallets ?? [])])]
    const before = worst(prev.reads, wallets, ref.networkKey, sec)
    const after = worst(cur.reads, wallets, ref.networkKey, sec)
    if (a && b) {
      if (a.raw === b.raw) {
        if (a.counted && a.valueUsd !== null && b.valueUsd !== null && a.amount !== null) e.price += b.valueUsd - a.valueUsd
        continue
      }
      const qty = a.amount !== null && b.amount !== null && a.priceUsd !== null ? (b.amount - a.amount) * a.priceUsd : null
      const px = a.amount !== null && b.amount !== null && a.priceUsd !== null && b.priceUsd !== null ? b.amount * (b.priceUsd - a.priceUsd) : null
      if (a.counted) {
        e.quantity += qty ?? 0
        e.price += px ?? 0
      }
      const pct = a.amount && b.amount !== null ? Math.abs(b.amount - a.amount) / Math.abs(a.amount) * 100 : 100
      const big = qty === null ? pct >= settings.minPercent : Math.abs(qty) >= settings.minUsd && pct >= settings.minPercent
      const change: Change = { ...base, kind: ref.category === 'staking' ? 'staking-change' : BigInt(b.raw) > BigInt(a.raw) ? 'balance-up' : 'balance-down', before: a.amount, after: b.amount, quantityUsd: qty, certainty: before === 'error' || after === 'error' || before === 'skipped' || after === 'skipped' ? 'uncertain' : 'confirmed' }
      if (!big) below++
      else (change.certainty === 'confirmed' ? confirmed : unsure).push(change)
    } else if (b && !a) {
      if (b.counted && b.valueUsd !== null) e.appeared += b.valueUsd
      // Seen now, not before: new only if the place was read completely before. Otherwise it may simply not have been seen.
      const sure = before === 'ok' && after !== 'error'
      const change: Change = { ...base, kind: 'new-asset', before: null, after: b.amount, quantityUsd: b.valueUsd, certainty: sure ? 'confirmed' : 'uncertain' }
      if (b.valueUsd !== null && b.valueUsd < settings.minUsd) below++
      else (sure ? confirmed : unsure).push(change)
    } else if (a && !b) {
      if (after === 'error' || after === 'skipped') {
        unsure.push({ ...base, kind: 'lookup-failed', before: a.amount, after: null, quantityUsd: a.valueUsd, certainty: 'uncertain' })
        continue
      }
      if (a.counted && a.valueUsd !== null) e.left -= a.valueUsd
      const sure = before !== 'error'
      const change: Change = { ...base, kind: 'asset-gone', before: a.amount, after: 0, quantityUsd: a.valueUsd === null ? null : -a.valueUsd, certainty: sure ? 'confirmed' : 'uncertain' }
      if (a.valueUsd !== null && a.valueUsd < settings.minUsd) below++
      else (sure ? confirmed : unsure).push(change)
    }
  }
  e.unexplained = e.totalDelta - (e.quantity + e.price + e.appeared + e.left)
  const order = (c: Change) => -Math.abs(c.quantityUsd ?? 0)
  return { comparable: true, reason: null, from: prev.at, to: cur.at, changes: confirmed.sort((x, y) => order(x) - order(y)), uncertain: unsure.sort((x, y) => order(x) - order(y)), explanation: e, belowThreshold: below }
}
