import { EngineError } from './errors.js'

/**
 * Limited retries with backoff, for failures that are usually momentary. At most `attempts` tries in total (the first one
 * included), a growing wait between them, and a hard cap on that wait so a request never hangs on a slow source.
 *  - timeouts and "unavailable": retried.
 *  - rate limited: retried only when the source said how long to wait and that is short; otherwise the limit is respected.
 *  - blocked, bad response, disabled, invalid input: never retried (trying again cannot change them).
 */
export interface RetryPolicy {
  attempts: number
  baseDelayMs: number
  maxDelayMs: number
  sleep: (ms: number) => Promise<void>
}

export const DEFAULT_RETRY: RetryPolicy = {
  attempts: 2,
  baseDelayMs: 300,
  maxDelayMs: 1500,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** The wait before the next try, or null when the error should not be retried. `attempt` is the number of tries already made. */
export function retryDelay(error: unknown, attempt: number, policy: RetryPolicy): number | null {
  if (!(error instanceof EngineError) || attempt >= policy.attempts) return null
  if (error.code === 'provider_timeout' || error.code === 'provider_unavailable') return Math.min(policy.baseDelayMs * 2 ** (attempt - 1), policy.maxDelayMs)
  if (error.code === 'provider_rate_limited' && error.retryAfterMs !== undefined && error.retryAfterMs <= policy.maxDelayMs) return Math.max(error.retryAfterMs, 0)
  return null
}

export async function withRetry<T>(task: () => Promise<T>, overrides: Partial<RetryPolicy> = {}): Promise<T> {
  const policy = { ...DEFAULT_RETRY, ...overrides }
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task()
    } catch (error) {
      const wait = retryDelay(error, attempt, policy)
      if (wait === null) throw error
      await policy.sleep(wait)
    }
  }
}
