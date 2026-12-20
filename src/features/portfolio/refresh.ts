import { useSyncExternalStore } from 'react'
import { fetchPrices } from '@/services/network'
import type { PriceQuote } from '@/shared/portfolioData'
import { networkByKey } from '@/shared/networks'
import { readOne, pool } from './fetch'
import type { NetworkPrices, PriceBook, SavedWallet, WalletNetworkInput } from './model'
import { applyResult, commitReads, getReads, pairKey, prune, type ReadsMap } from './reads'

/**
 * How the readings are refreshed, so that a visit, a click on "read all" or on a failed line never turns into a flood of requests:
 *  - at most a few reads at a time, for the whole page;
 *  - the same address on the same network is never read twice at once;
 *  - a pair read a moment ago is not read again, and one that failed may be retried after a short pause;
 *  - a failure keeps the last good reading (see reads.ts).
 */
export interface RefresherOptions {
  read: (wallet: SavedWallet, networkKey: string) => Promise<WalletNetworkInput>
  now?: () => number
  width?: number
  /** After a good reading the same pair is not read again for this long. */
  freshMs?: number
  /** After a failed reading it can be retried after this long. */
  retryMs?: number
  get?: () => ReadsMap
  set?: (m: ReadsMap) => void
}

export class Refresher {
  private readonly inflight = new Set<string>()
  private readonly last = new Map<string, { at: number; ok: boolean }>()
  private readonly listeners = new Set<() => void>()
  private runs = 0
  private snapshotBusy: string[] = []
  private readonly o: Required<Omit<RefresherOptions, 'read'>> & Pick<RefresherOptions, 'read'>
  constructor(options: RefresherOptions) {
    this.o = { now: Date.now, width: 4, freshMs: 20_000, retryMs: 5_000, get: getReads, set: commitReads, ...options }
  }

  /** The pairs being read now, as wallet|network keys. */
  busy = (): string[] => this.snapshotBusy
  /** How many batches have finished. A change means a new reading is complete. */
  settled = (): number => this.runs
  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l)
    return () => this.listeners.delete(l)
  }
  private emit(): void {
    this.snapshotBusy = [...this.inflight]
    for (const l of this.listeners) l()
  }

  /** What would be read now: skips what is being read, was read a moment ago, or failed a moment ago. */
  eligible(pairs: Array<{ walletId: string; networkKey: string }>): Array<{ walletId: string; networkKey: string }> {
    const t = this.o.now()
    return pairs.filter((p) => {
      const k = pairKey(p.walletId, p.networkKey)
      if (this.inflight.has(k)) return false
      const l = this.last.get(k)
      return !l || t - l.at >= (l.ok ? this.o.freshMs : this.o.retryMs)
    })
  }

  async run(wallets: SavedWallet[], pairs: Array<{ walletId: string; networkKey: string }>): Promise<number> {
    const byId = new Map(wallets.map((w) => [w.id, w]))
    const todo = this.eligible(pairs).filter((p) => byId.has(p.walletId) && networkByKey(p.networkKey))
    if (todo.length === 0) return 0
    for (const p of todo) this.inflight.add(pairKey(p.walletId, p.networkKey))
    this.emit()
    await pool(
      todo.map((p) => async () => {
        const key = pairKey(p.walletId, p.networkKey)
        const w = byId.get(p.walletId) as SavedWallet
        try {
          const input = await this.o.read(w, p.networkKey)
          const failed = [input.balance, input.tokens, input.positions].some((r) => r.status === 'error')
          this.o.set(applyResult(this.o.get(), input, new Date(this.o.now()).toISOString()))
          this.last.set(key, { at: this.o.now(), ok: !failed })
        } catch {
          // A read that throws is a failed read: the last good data stays.
          this.last.set(key, { at: this.o.now(), ok: false })
        } finally {
          this.inflight.delete(key)
          this.emit()
        }
      }),
      this.o.width,
    )
    this.runs++
    this.emit()
    return todo.length
  }
}

export const refresher = new Refresher({ read: (w, k) => readOne(w, networkByKey(k) as NonNullable<ReturnType<typeof networkByKey>>) })
export const useBusy = (): string[] => useSyncExternalStore(refresher.subscribe, refresher.busy, () => [])
export const useSettled = (): number => useSyncExternalStore(refresher.subscribe, refresher.settled, () => 0)

// ------------------------------------------------------------------------------------------------------------------ prices

interface PriceEntry {
  status: 'ok' | 'test-network'
  quotes: Record<string, PriceQuote>
  at: number
}
const PRICE_MAX_AGE_MS = 60 * 60_000
let priceStore: Record<string, PriceEntry> = {}
const priceListeners = new Set<() => void>()
let priceVersion = 0
const subscribePrices = (l: () => void) => (priceListeners.add(l), () => priceListeners.delete(l))
export const usePriceVersion = (): number => useSyncExternalStore(subscribePrices, () => priceVersion, () => 0)

/** The prices in use. A quote older than an hour is not used (the price would be too old to call an estimate), and a failed lookup never invents one. */
export function priceBook(now = Date.now()): PriceBook {
  const out: PriceBook = {}
  for (const [k, e] of Object.entries(priceStore)) {
    const book: NetworkPrices = e.status === 'test-network' ? { status: 'test-network', quotes: {} } : now - e.at <= PRICE_MAX_AGE_MS ? { status: 'ok', quotes: e.quotes } : { status: 'error', quotes: {} }
    out[k] = book
  }
  return out
}
/** Whether prices were looked up for a network in this visit. */
export const hasPrices = (networkKey: string): boolean => networkKey in priceStore

/** The time of the oldest price in use. */
export const oldestPriceAt = (): number | null => {
  const t = Object.values(priceStore).filter((e) => e.status === 'ok').map((e) => e.at)
  return t.length ? Math.min(...t) : null
}

/** Looks up the prices of what the readings hold, one request per network (a few ids at a time). A failure keeps the previous quotes until they are too old. */
export async function refreshPrices(wallets: SavedWallet[], map: ReadsMap = getReads(), fetcher: typeof fetchPrices = fetchPrices): Promise<void> {
  const ids = new Map<string, Set<string>>()
  for (const w of wallets) {
    for (const k of w.networks) {
      const p = map[pairKey(w.id, k)]
      const set = ids.get(k) ?? new Set<string>(['native'])
      for (const t of p?.tokens.data?.items ?? []) set.add(t.id)
      for (const x of p?.positions.data?.positions ?? []) set.add(x.assetId)
      ids.set(k, set)
    }
  }
  await pool(
    [...ids.entries()].map(([key, set]) => async () => {
      if (networkByKey(key)?.environment === 'testnet') {
        priceStore = { ...priceStore, [key]: { status: 'test-network', quotes: {}, at: Date.now() } }
        return
      }
      const list = [...set]
      const quotes: Record<string, PriceQuote> = {}
      try {
        for (let at = 0; at < list.length; at += 40) Object.assign(quotes, (await fetcher(key, list.slice(at, at + 40))).quotes)
        // Quotes found earlier for other assets of the network stay: a refresh for one address must not unprice another's.
        priceStore = { ...priceStore, [key]: { status: 'ok', quotes: { ...(priceStore[key]?.quotes ?? {}), ...quotes }, at: Date.now() } }
      } catch {
        // keep what there was
      }
    }),
    3,
  )
  priceVersion++
  for (const l of priceListeners) l()
}

/** Reads the given addresses on their networks, then the prices of what was found. Returns how many pairs were really read. */
export async function refreshWallets(wallets: SavedWallet[], only?: { walletId?: string; networkKey?: string }, r: Refresher = refresher): Promise<number> {
  const pairs = wallets.flatMap((w) => w.networks.map((k) => ({ walletId: w.id, networkKey: k }))).filter((p) => (!only?.walletId || p.walletId === only.walletId) && (!only?.networkKey || p.networkKey === only.networkKey))
  const n = await r.run(wallets, pairs)
  if (n > 0) await refreshPrices(wallets)
  commitReads(prune(getReads(), wallets))
  return n
}

/** For tests. */
export function resetPrices(): void {
  priceStore = {}
}
