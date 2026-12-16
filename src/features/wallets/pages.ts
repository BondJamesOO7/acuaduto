import type { ActivityItem, ActivityData, TokenHolding, TokensData } from '@/shared/wallet'
import { appendActivity } from '@/shared/activity'

/**
 * The extra pages ("load more") that sit on top of the first overview. Every block of extra rows belongs to one wallet and one
 * overview reading: when the wallet, the network or the reading changes, old rows are never shown, and an answer that arrives
 * late for a wallet that is no longer the current one is ignored.
 */
export interface PageState {
  /** Wallet and network the extra rows belong to. */
  owner: string
  /** The overview reading the extra rows continue from. */
  stamp: string
  tokens: TokenHolding[]
  /** undefined: not loaded yet (use the overview's cursor). null: no more pages. */
  tokensCursor: string | null | undefined
  activity: ActivityItem[]
  activityCursor: string | null | undefined
}

export const EMPTY_PAGES: PageState = { owner: '', stamp: '', tokens: [], tokensCursor: undefined, activity: [], activityCursor: undefined }

/** One key for "this wallet on this network". */
export function ownerKey(address: string | undefined, chainId: number | undefined): string {
  return address ? `${chainId ?? 'unknown'}:${address.toLowerCase()}` : ''
}

/** The extra pages that belong to the given wallet and reading, or none. */
export function pagesFor(state: PageState, owner: string, stamp: string): PageState {
  return state.owner === owner && state.stamp === stamp ? state : { ...EMPTY_PAGES, owner, stamp }
}

export function withTokensPage(state: PageState, owner: string, stamp: string, page: TokensData): PageState {
  const base = pagesFor(state, owner, stamp)
  return { ...base, tokens: mergeTokens(base.tokens, page.items), tokensCursor: page.nextCursor }
}

export function withActivityPage(state: PageState, owner: string, stamp: string, page: ActivityData): PageState {
  const base = pagesFor(state, owner, stamp)
  return { ...base, activity: appendActivity(base.activity, page.items), activityCursor: page.nextCursor }
}

/** Adds tokens without repeating a contract. */
export function mergeTokens(base: TokenHolding[], more: TokenHolding[]): TokenHolding[] {
  const seen = new Set(base.map((t) => t.contract.toLowerCase()))
  return [...base, ...more.filter((t) => !seen.has(t.contract.toLowerCase()) && !!seen.add(t.contract.toLowerCase()))]
}
