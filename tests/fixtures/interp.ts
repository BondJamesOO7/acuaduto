/**
 * FIXTURES for the Interpretation and Knowledge Engine tests. Hand made canonical records and contexts. None of this is real
 * data and no test using it is a check against a real source.
 */
import { buildWalletContext } from '../../src/shared/intelligence/context'
import { entityId } from '../../src/shared/intelligence/ids'
import type { CanonicalEvent, CanonicalTransaction, WalletContext } from '../../src/shared/intelligence/types'
import { BASE, CP, MARKET, TOK, W, activityResult, dataset, ev, hash, tx } from './canon'

export const T0 = Date.parse('2026-12-10T10:00:00.000Z')
/** An ISO time `minutes` after the fixed start. */
export const at = (minutes: number): string => new Date(T0 + minutes * 60_000).toISOString()
export const NOW = () => Date.parse('2026-12-17T12:00:00.000Z')

export type Rec = CanonicalTransaction | CanonicalEvent

export interface CtxOptions {
  /** The activity dataset state: "complete" or "partial" (more history exists). */
  complete?: boolean
  wallet?: string
  net?: string
}

/**
 * A context from records given OLDEST FIRST. The timeline is the same records NEWEST FIRST, which is the order a source returns.
 */
export function ctxFrom(records: Rec[], options: CtxOptions = {}): WalletContext {
  const txs = records.filter((r): r is CanonicalTransaction => 'kind' in r)
  const events = records.filter((r): r is CanonicalEvent => 'logIndex' in r)
  const order = [...records].reverse().map((r) => r.id)
  const complete = options.complete ?? false
  const activity = activityResult(txs, events, { order, status: complete ? 'ok' : 'partial', provenance: { state: complete ? 'complete' : 'partial' } })
  const wallet = options.wallet ? { wallet: { id: entityId.address(options.net ?? BASE, options.wallet), address: options.wallet } } : {}
  return buildWalletContext(dataset(activity, wallet), { now: NOW })
}

let counter = 100
/** A contract call from the wallet. Defaults to `createMarket` on the market contract. */
export function call(minute: number, over: Parameters<typeof tx>[1] = {}): CanonicalTransaction {
  counter += 1
  return tx(counter, { contract: true, to: MARKET, timestamp: at(minute), ...over })
}

export function approval(minute: number, spender = MARKET, over: Parameters<typeof tx>[1] = {}): CanonicalTransaction {
  counter += 1
  return tx(counter, {
    contract: true,
    to: TOK,
    method: 'approve',
    timestamp: at(minute),
    approval: { spender: { id: entityId.address(BASE, spender), address: spender }, kind: 'amount', raw: '1000000' },
    ...over,
  })
}

export function transferOut(minute: number, to = CP, over: Parameters<typeof ev>[2] = {}): CanonicalEvent {
  counter += 1
  return ev(counter, 0, { from: W, to, timestamp: at(minute), ...over })
}

export function nativeTo(minute: number, to = CP, over: Parameters<typeof tx>[1] = {}): CanonicalTransaction {
  counter += 1
  return tx(counter, { to, timestamp: at(minute), value: { raw: '1000', decimals: 18, symbol: 'ETH', asset: entityId.native(BASE) }, ...over })
}

export { hash }
