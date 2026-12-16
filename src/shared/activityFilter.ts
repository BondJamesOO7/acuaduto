import { shortAddress } from './address'
import { interpretActivity, type ActivityType } from './interpret'
import type { ActivityItem, TxStatus } from './wallet'

export interface ActivityFilters {
  /** Free text. Every word must match somewhere in the row; case and accents do not matter. */
  query: string
  type: ActivityType | 'all'
  status: TxStatus | 'all'
  /** "native", a token contract address (lower case) or "all". */
  asset: string
}

export const NO_FILTERS: ActivityFilters = { query: '', type: 'all', status: 'all', asset: 'all' }

export function hasActiveFilters(f: ActivityFilters): boolean {
  return f.query.trim() !== '' || f.type !== 'all' || f.status !== 'all' || f.asset !== 'all'
}

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** The asset a row moves: "native" for ETH, the token contract in lower case, or null when it moves none. */
export function assetKey(item: Pick<ActivityItem, 'asset'>): string | null {
  if (!item.asset) return null
  return item.asset.type === 'native' ? 'native' : (item.asset.contract?.toLowerCase() ?? null)
}

/** The assets that appear in the loaded rows, for the asset filter. */
export function assetOptions(items: ActivityItem[]): Array<{ key: string; label: string }> {
  const seen = new Map<string, string>()
  for (const item of items) {
    const key = assetKey(item)
    if (key && !seen.has(key)) seen.set(key, key === 'native' ? 'ETH' : (item.asset?.symbol ?? shortAddress(key)))
  }
  return [...seen].map(([key, label]) => ({ key, label })).sort((a, b) => (a.key === 'native' ? -1 : b.key === 'native' ? 1 : a.label.localeCompare(b.label)))
}

/** The types and statuses that appear in the loaded rows. */
export function presentTypes(items: ActivityItem[]): ActivityType[] {
  return [...new Set(items.map((i) => interpretActivity(i).type))]
}

/** Rows (events) and distinct transactions in a list. One transaction can have several rows, for example a bet and its transfer. */
export function countEvents(items: ActivityItem[]): { events: number; transactions: number } {
  return { events: items.length, transactions: new Set(items.map((i) => i.hash)).size }
}

/** How many rows of the list belong to the same transaction as this one (including itself). */
export function eventsInTransaction(items: ActivityItem[], hash: string): number {
  return items.reduce((n, i) => n + (i.hash === hash ? 1 : 0), 0)
}

/**
 * Filters the loaded rows. The order is kept exactly as given. `labelOf` returns the text of a type in the current
 * language, so a search for "aprovação" finds approvals. A search needs no exact match: every word only has to appear
 * in the type, the hash, an address, the method, the token symbol or the token contract.
 */
export function filterActivity(items: ActivityItem[], filters: ActivityFilters, labelOf: (type: ActivityType) => string): ActivityItem[] {
  const words = fold(filters.query).split(/\s+/).filter(Boolean)
  return items.filter((item) => {
    const interpretation = interpretActivity(item)
    if (filters.type !== 'all' && interpretation.type !== filters.type) return false
    if (filters.status !== 'all' && item.status !== filters.status) return false
    if (filters.asset !== 'all' && assetKey(item) !== filters.asset) return false
    if (words.length === 0) return true
    const haystack = fold(
      [labelOf(interpretation.type), interpretation.type, item.hash, item.from, item.to, item.method, item.asset?.symbol, item.asset?.contract, item.approval?.spender].filter(Boolean).join(' '),
    )
    return words.every((w) => haystack.includes(w))
  })
}
