import { describe, expect, test } from 'bun:test'
import { TtlCache } from '../../server/engine/cache'
import { RateLimiter, Semaphore } from '../../server/engine/limits'

const opts = { ttlMs: 1000, errorTtlMs: 200 }

describe('TtlCache', () => {
  test('serves a fresh entry from memory and loads again after it expires', async () => {
    let now = 0
    const cache = new TtlCache<number>(10, () => now)
    let calls = 0
    const load = () => Promise.resolve(++calls)
    expect((await cache.getOrLoad('k', opts, load)).cached).toBe(false)
    now = 500
    const hit = await cache.getOrLoad('k', opts, load)
    expect(hit.cached).toBe(true)
    expect(calls).toBe(1)
    now = 1500
    const again = await cache.getOrLoad('k', opts, load)
    expect(again.cached).toBe(false)
    expect(calls).toBe(2)
  })

  test('single flight: simultaneous requests share one load', async () => {
    const cache = new TtlCache<number>()
    let calls = 0
    const load = async () => {
      calls += 1
      await new Promise((r) => setTimeout(r, 10))
      return 7
    }
    const results = await Promise.all([cache.getOrLoad('k', opts, load), cache.getOrLoad('k', opts, load), cache.getOrLoad('k', opts, load)])
    expect(calls).toBe(1)
    expect(results.every((r) => r.ok && r.value === 7)).toBe(true)
  })

  test('errors are remembered briefly, then retried', async () => {
    let now = 0
    const cache = new TtlCache<number>(10, () => now)
    let calls = 0
    const fail = () => {
      calls += 1
      return Promise.reject(new Error('down'))
    }
    expect((await cache.getOrLoad('k', opts, fail)).ok).toBe(false)
    now = 100
    const cached = await cache.getOrLoad('k', opts, fail)
    expect(cached.ok).toBe(false)
    expect(cached.cached).toBe(true)
    expect(calls).toBe(1)
    now = 300
    await cache.getOrLoad('k', opts, fail)
    expect(calls).toBe(2)
  })

  test('refresh skips a fresh entry, but not one younger than the minimum interval', async () => {
    let now = 0
    const cache = new TtlCache<number>(10, () => now)
    let calls = 0
    const load = () => Promise.resolve(++calls)
    const long = { ttlMs: 60_000, errorTtlMs: 200, minRefreshMs: 5000 }
    now = 1000
    await cache.getOrLoad('long', long, load)
    now = 3000
    expect((await cache.getOrLoad('long', { ...long, refresh: true }, load)).cached).toBe(true)
    now = 7000
    expect((await cache.getOrLoad('long', { ...long, refresh: true }, load)).cached).toBe(false)
  })

  test('never holds more than the maximum number of entries', async () => {
    const cache = new TtlCache<number>(3)
    for (let i = 0; i < 10; i++) await cache.getOrLoad(`k${i}`, { ttlMs: 60_000, errorTtlMs: 1 }, () => Promise.resolve(i))
    expect(cache.size).toBe(3)
  })

  test('different keys never share data (wallets are kept apart)', async () => {
    const cache = new TtlCache<string>()
    await cache.getOrLoad('84532:0xaaa:balance', opts, () => Promise.resolve('A'))
    const other = await cache.getOrLoad('84532:0xbbb:balance', opts, () => Promise.resolve('B'))
    expect(other.ok && other.value).toBe('B')
  })
})

describe('RateLimiter', () => {
  test('allows the limit, then refuses until the window ends', () => {
    let now = 0
    const limiter = new RateLimiter(2, 1000, () => now)
    expect(limiter.hit('a').allowed).toBe(true)
    expect(limiter.hit('a').allowed).toBe(true)
    const blocked = limiter.hit('a')
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
    expect(limiter.hit('b').allowed).toBe(true)
    now = 1001
    expect(limiter.hit('a').allowed).toBe(true)
  })
})

describe('Semaphore', () => {
  test('never runs more tasks than the maximum at once', async () => {
    const gate = new Semaphore(2)
    let active = 0
    let peak = 0
    const task = async () => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 5))
      active -= 1
    }
    await Promise.all(Array.from({ length: 6 }, () => gate.run(task)))
    expect(peak).toBe(2)
  })
})
