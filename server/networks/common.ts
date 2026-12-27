import { EngineError } from '../engine/errors.js'
import { fetchJson } from '../engine/http.js'
import { Semaphore } from '../engine/limits.js'
import { withRetry, type RetryPolicy } from '../engine/retry.js'
import type { NativeAmount } from '../../src/shared/networkData.js'

export interface ReaderDeps {
  timeoutMs: number
  fetchImpl?: typeof fetch
  retry?: Partial<RetryPolicy>
  /** Spacing between calls to a source with a low keyless rate (tests set 0). */
  paceMs?: number
  /** Optional server-side Alchemy keys, scoped to the corresponding EVM mainnet. */
  alchemyApiKeys?: Partial<Record<'base' | 'ethereum' | 'bnb', string>>
}
/** Calls a fixed host with the shared safe fetch (https only, fixed hosts, no redirects, size and time caps, safe errors). */
export class Caller {
  private readonly gate: Semaphore
  private last = 0
  constructor(
    private readonly hosts: readonly string[],
    private readonly deps: ReaderDeps,
    private readonly options: { concurrency?: number; minGapMs?: number; headers?: Record<string, string> } = {},
  ) {
    this.gate = new Semaphore(options.concurrency ?? 2)
  }
  async call(url: URL, body?: unknown): Promise<unknown> {
    return withRetry(
      () =>
        this.gate.run(async () => {
          // A source with a per second limit is spaced out, so one visitor cannot use up its budget.
          if (this.options.minGapMs) {
            const wait = this.last + this.options.minGapMs - Date.now()
            if (wait > 0) await new Promise((r) => setTimeout(r, wait))
            this.last = Date.now()
          }
          return fetchJson(url, { allowedHosts: this.hosts, timeoutMs: this.deps.timeoutMs, fetchImpl: this.deps.fetchImpl, body, headers: { 'user-agent': 'meridian-web3/0.1', ...this.options.headers } })
        }),
      this.deps.retry,
    )
  }
}
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const bad = (): EngineError => new EngineError('provider_bad_response')
export function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}
export function integer(v: unknown): number | null {
  const n = typeof v === 'string' && /^\d{1,16}$/.test(v) ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}
/** A decimal integer string from a provider, or null. Exact: never goes through a float. */
export function rawAmount(v: unknown): string | null {
  if (typeof v === 'string' && /^\d{1,80}$/.test(v)) return v
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) return String(v)
  return null
}
export const iso = (seconds: number | null): string | null => (seconds !== null && seconds > 0 ? new Date(seconds * 1000).toISOString() : null)
export const amount = (raw: string, decimals: number, symbol: string): NativeAmount => ({ raw, decimals, symbol })
/** The only parameter names a cursor may carry: the ones the sources themselves use to continue a list. */
const CURSOR_KEYS = new Set(['block_number', 'index', 'items_count', 'hash', 'value', 'fee', 'inserted_at', 'page', 'next', 'before', 'offset', 'transaction_index', 'block_hash', 'token_contract_address_hash', 'token_type', 'id', 'token_id', 'fiat_value', 'holders_count', 'market_cap', 'batch_log_index', 'batch_block_hash', 'batch_transaction_hash', 'index_in_batch'])
/** An opaque cursor: base64url of a small JSON object of plain values. Decoded and checked, never trusted. */
export function encodeCursor(value: Record<string, string | number | null>): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}
export function decodeCursor(text: string): Record<string, string | number | null> {
  if (!/^[A-Za-z0-9_-]{1,600}$/.test(text)) throw new EngineError('invalid_parameter')
  try {
    const value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as unknown
    if (!isRecord(value) || Object.keys(value).length > 8) throw new Error('shape')
    const out: Record<string, string | number | null> = {}
    for (const [k, v] of Object.entries(value)) {
      if (!CURSOR_KEYS.has(k) || !(v === null || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 220 && /^[\w.:\-=+/ ]*$/.test(v)))) throw new Error('value')
      out[k] = v
    }
    return out
  } catch {
    throw new EngineError('invalid_parameter')
  }
}
