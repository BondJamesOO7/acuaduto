import type { NetworkState } from '@/lib/wallet'
import type { ErrorCode, Section, WalletOverview } from '@/shared/wallet'

/** What the Wallets and Dashboard screens show, decided in one place so every screen agrees and it can be tested without a browser. */
export type OverviewViewState =
  | { kind: 'disconnected' }
  | { kind: 'unsupported-network'; chainId?: number }
  | { kind: 'loading' }
  | { kind: 'error'; code: ErrorCode | 'unknown' }
  /** `stale`: the last automatic update failed, so the data shown may be out of date. */
  | { kind: 'ready'; overview: WalletOverview; refreshing: boolean; stale: boolean }

export interface QueryLike {
  isPending: boolean
  isError: boolean
  isFetching: boolean
  data: WalletOverview | undefined
  error: unknown
}

export function deriveViewState(input: { network: NetworkState; chainId?: number; query: QueryLike }): OverviewViewState {
  const { network, query } = input
  if (network === 'none') return { kind: 'disconnected' }
  if (network === 'unsupported') return { kind: 'unsupported-network', chainId: input.chainId }
  if (query.data) return { kind: 'ready', overview: query.data, refreshing: query.isFetching, stale: query.isError }
  if (query.isError) {
    const code = typeof query.error === 'object' && query.error !== null && 'code' in query.error ? String(query.error.code) : 'unknown'
    return { kind: 'error', code: code as ErrorCode | 'unknown' }
  }
  return { kind: 'loading' }
}

/** True when some sections of an overview could not be loaded but at least one could (partial data). */
export function isPartial(overview: WalletOverview): boolean {
  const sections: Section<unknown>[] = [overview.nativeBalance, overview.tokens, overview.activity]
  const failed = sections.filter((s) => s.status === 'error').length
  return failed > 0 && failed < sections.length
}

/** Sections whose data is the last good reading because the latest update failed. */
export function staleSections(overview: WalletOverview): Array<'balance' | 'tokens' | 'activity'> {
  const out: Array<'balance' | 'tokens' | 'activity'> = []
  if (overview.nativeBalance.status === 'ok' && overview.nativeBalance.stale) out.push('balance')
  if (overview.tokens.status === 'ok' && overview.tokens.stale) out.push('tokens')
  if (overview.activity.status === 'ok' && overview.activity.stale) out.push('activity')
  return out
}

export function failedSections(overview: WalletOverview): Array<'balance' | 'tokens' | 'activity'> {
  const out: Array<'balance' | 'tokens' | 'activity'> = []
  if (overview.nativeBalance.status === 'error') out.push('balance')
  if (overview.tokens.status === 'error') out.push('tokens')
  if (overview.activity.status === 'error') out.push('activity')
  return out
}
