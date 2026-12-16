import type { ActivityItem } from './wallet.js'

/** Newest first. A pending transaction (no time yet) comes before everything else. Ties break on block and id so the order is stable. */
export function newestFirst(a: ActivityItem, b: ActivityItem): number {
  if (a.timestamp === null && b.timestamp !== null) return -1
  if (b.timestamp === null && a.timestamp !== null) return 1
  if (a.timestamp !== b.timestamp) return (b.timestamp ?? '') > (a.timestamp ?? '') ? 1 : -1
  if (a.blockNumber !== b.blockNumber) return (b.blockNumber ?? 0) - (a.blockNumber ?? 0)
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

/** Adds more rows to a list: rows with an id already there are ignored, and the result is sorted newest first. */
export function appendActivity(existing: ActivityItem[], more: ActivityItem[]): ActivityItem[] {
  const byId = new Map<string, ActivityItem>()
  for (const item of [...existing, ...more]) if (!byId.has(item.id)) byId.set(item.id, item)
  return [...byId.values()].sort(newestFirst)
}
