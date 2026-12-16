/**
 * A fixed window rate limiter in memory, keyed by client. It protects the provider quotas from one noisy client. Like the
 * cache, it lives per warm serverless instance, so it is a speed bump and not a guarantee.
 */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>()

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Counts one request. Returns allowed, and the seconds to wait when it is not. */
  hit(key: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = this.now()
    if (this.windows.size > 5000) for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k)
    const current = this.windows.get(key)
    if (!current || current.resetAt <= now) {
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs })
      return { allowed: true, retryAfterSeconds: 0 }
    }
    current.count += 1
    return current.count <= this.limit ? { allowed: true, retryAfterSeconds: 0 } : { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) }
  }
}

/** At most `max` tasks at the same time. The rest wait their turn. */
export class Semaphore {
  private active = 0
  private readonly queue: Array<() => void> = []

  constructor(private readonly max: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.queue.push(resolve))
    this.active += 1
    try {
      return await task()
    } finally {
      this.active -= 1
      this.queue.shift()?.()
    }
  }
}
