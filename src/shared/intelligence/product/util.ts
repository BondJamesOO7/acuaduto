import type { WalletKnowledge } from '../knowledge/types.js'

/** The latest timestamp among the records a finding rests on, when the snapshots have one. */
export function lastActivityAt(k: WalletKnowledge, records: string[]): string | null {
  let best: number | null = null
  for (const id of records) {
    const ts = k.evidence[id]?.timestamp
    const ms = ts ? Date.parse(ts) : NaN
    if (Number.isFinite(ms) && (best === null || ms > best)) best = ms
  }
  return best === null ? null : new Date(best).toISOString()
}

