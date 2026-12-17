/**
 * A small in-memory cache with a time to live, a size cap and "single flight": when several requests ask for the same key
 * at the same moment, one provider call serves all of them. Errors are cached for a short time so an outage is not hammered.
 *
 * Limit: serverless functions keep this memory only while an instance is warm, and every instance has its own copy. It
 * lowers repeated calls, it does not guarantee them. A shared cache would need a store, which is not part of this version.
 */
export type CacheResult<T> =
  | { ok: true; value: T; cached: boolean; at: number; /** Set when the latest update failed and `value` is the last good reading (at the time `at`). */ staleError?: unknown }
  | { ok: false; error: unknown; cached: boolean; at: number }

interface Entry<T> {
  at: number
  expires: number
  outcome: { ok: true; value: T } | { ok: false; error: unknown }
  /** The last successful reading, kept so a failed update does not erase valid data. */
  lastGood?: { value: T; at: number }
  staleError?: unknown
}

/** A last good reading older than this is no longer shown when an update fails. */
export const MAX_STALE_MS = 10 * 60_000

export interface LoadOptions {
  ttlMs: number
  errorTtlMs: number
  /** Skip a fresh entry. Ignored while the entry is younger than minRefreshMs. */
  refresh?: boolean
  minRefreshMs?: number
}

export class TtlCache<T> {
  private readonly entries = new Map<string, Entry<T>>()
  private readonly inflight = new Map<string, Promise<CacheResult<T>>>()

  constructor(
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.entries.size
  }

  /** Removes every entry whose key starts with the prefix (for example one wallet on one network). Returns how many. */
  deletePrefix(prefix: string): number {
    let n = 0
    for (const key of [...this.entries.keys()]) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key)
        n += 1
      }
    }
    return n
  }

  clear(): void {
    this.entries.clear()
    this.inflight.clear()
  }

  async getOrLoad(key: string, options: LoadOptions, loader: () => Promise<T>): Promise<CacheResult<T>> {
    const now = this.now()
    const hit = this.entries.get(key)
    if (hit && hit.expires > now) {
      const tooYoungToRefresh = now - hit.at < (options.minRefreshMs ?? 5000)
      if (!options.refresh || tooYoungToRefresh) return { ...hit.outcome, cached: true, at: hit.at, ...(hit.staleError !== undefined ? { staleError: hit.staleError } : {}) }
    }
    const running = this.inflight.get(key)
    if (running) return running

    const task = (async (): Promise<CacheResult<T>> => {
      const at = this.now()
      try {
        const value = await loader()
        this.store(key, { at, expires: at + options.ttlMs, outcome: { ok: true, value }, lastGood: { value, at } })
        return { ok: true, value, cached: false, at }
      } catch (error) {
        // A failed update keeps the last good reading (for a limited time) instead of replacing it with an error.
        const good = this.entries.get(key)?.lastGood
        if (good && at - good.at <= MAX_STALE_MS) {
          this.store(key, { at: good.at, expires: at + options.errorTtlMs, outcome: { ok: true, value: good.value }, lastGood: good, staleError: error })
          return { ok: true, value: good.value, cached: true, at: good.at, staleError: error }
        }
        this.store(key, { at, expires: at + options.errorTtlMs, outcome: { ok: false, error } })
        return { ok: false, error, cached: false, at }
      } finally {
        this.inflight.delete(key)
      }
    })()
    this.inflight.set(key, task)
    return task
  }

  private store(key: string, entry: Entry<T>): void {
    this.entries.delete(key)
    this.entries.set(key, entry)
    if (this.entries.size > this.maxEntries) {
      const now = this.now()
      for (const [k, e] of this.entries) if (e.expires <= now) this.entries.delete(k)
      while (this.entries.size > this.maxEntries) {
        const oldest = this.entries.keys().next()
        if (oldest.done) break
        this.entries.delete(oldest.value)
      }
    }
  }
}
