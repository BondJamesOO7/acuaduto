export interface BudgetLimits {
  callsPerHour: number
  callsPerWalletPerHour: number
  tokensPerDay: number
}

export type BudgetScope = 'calls-per-hour' | 'calls-per-wallet-per-hour' | 'tokens-per-day'

export type Reservation = { ok: true; id: number; hourBucket: number; dayBucket: number; wallet: string; estimate: number } | { ok: false; scope: BudgetScope; retryAfterMs: number }

const HOUR = 3_600_000
const DAY = 86_400_000

/**
 * Consumption control for model calls. A call is RESERVED before it is made (so concurrent calls cannot overshoot a limit)
 * and SETTLED afterwards with the tokens the provider reported, or the estimate when it reported none. A call that was never
 * made is released. Windows are fixed (clock hours and days, UTC).
 *
 * Limit: it lives in the memory of one server instance, so every warm instance has its own counters. It bounds what one
 * instance can spend; a hard global ceiling would need shared storage, which this version does not have. The provider's own
 * spending limit is the real cap and should be set there.
 */
export class UsageBudget {
  private calls = new Map<number, number>()
  private walletCalls = new Map<string, number>()
  private tokens = new Map<number, number>()
  private nextId = 1

  constructor(
    private readonly limits: BudgetLimits,
    private readonly now: () => number = Date.now,
  ) {}

  reserve(wallet: string, estimatedTokens: number): Reservation {
    const t = this.now()
    const hourBucket = Math.floor(t / HOUR)
    const dayBucket = Math.floor(t / DAY)
    this.prune(hourBucket, dayBucket)
    const untilHour = (hourBucket + 1) * HOUR - t
    const untilDay = (dayBucket + 1) * DAY - t
    if ((this.calls.get(hourBucket) ?? 0) >= this.limits.callsPerHour) return { ok: false, scope: 'calls-per-hour', retryAfterMs: untilHour }
    if ((this.walletCalls.get(`${hourBucket}:${wallet}`) ?? 0) >= this.limits.callsPerWalletPerHour) return { ok: false, scope: 'calls-per-wallet-per-hour', retryAfterMs: untilHour }
    if ((this.tokens.get(dayBucket) ?? 0) + estimatedTokens > this.limits.tokensPerDay) return { ok: false, scope: 'tokens-per-day', retryAfterMs: untilDay }
    this.calls.set(hourBucket, (this.calls.get(hourBucket) ?? 0) + 1)
    this.walletCalls.set(`${hourBucket}:${wallet}`, (this.walletCalls.get(`${hourBucket}:${wallet}`) ?? 0) + 1)
    this.tokens.set(dayBucket, (this.tokens.get(dayBucket) ?? 0) + estimatedTokens)
    return { ok: true, id: this.nextId++, hourBucket, dayBucket, wallet, estimate: estimatedTokens }
  }

  /** Replaces the estimate with what the call really used, when the provider said. */
  settle(reservation: Extract<Reservation, { ok: true }>, actualTokens: number | null): void {
    if (actualTokens === null) return
    this.tokens.set(reservation.dayBucket, Math.max(0, (this.tokens.get(reservation.dayBucket) ?? 0) - reservation.estimate + actualTokens))
  }

  /** Gives a reservation back when no call was made. */
  release(reservation: Extract<Reservation, { ok: true }>): void {
    this.calls.set(reservation.hourBucket, Math.max(0, (this.calls.get(reservation.hourBucket) ?? 0) - 1))
    const key = `${reservation.hourBucket}:${reservation.wallet}`
    this.walletCalls.set(key, Math.max(0, (this.walletCalls.get(key) ?? 0) - 1))
    this.tokens.set(reservation.dayBucket, Math.max(0, (this.tokens.get(reservation.dayBucket) ?? 0) - reservation.estimate))
  }

  snapshot(): { callsThisHour: number; tokensToday: number } {
    const t = this.now()
    return { callsThisHour: this.calls.get(Math.floor(t / HOUR)) ?? 0, tokensToday: this.tokens.get(Math.floor(t / DAY)) ?? 0 }
  }

  private prune(hourBucket: number, dayBucket: number): void {
    for (const k of this.calls.keys()) if (k < hourBucket) this.calls.delete(k)
    for (const k of this.walletCalls.keys()) if (Number(k.split(':')[0]) < hourBucket) this.walletCalls.delete(k)
    for (const k of this.tokens.keys()) if (k < dayBucket) this.tokens.delete(k)
    // A hard bound, in case many wallets arrive within one hour.
    while (this.walletCalls.size > 5000) {
      const first = this.walletCalls.keys().next()
      if (first.done) break
      this.walletCalls.delete(first.value)
    }
  }
}
