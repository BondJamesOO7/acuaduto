import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useWallet } from '@/lib/wallet'
import { appendActivity } from '@/shared/activity'
import { fetchActivityPage, fetchOverview, fetchTokensPage } from '@/services/wallet'
import { SUPPORTED_CHAIN, type ActivityItem, type Address, type ErrorCode, type TokenHolding } from '@/shared/wallet'
import { ApiError } from '@/services/api'
import { deriveViewState } from './state'

interface Extra {
  /** The overview these extra pages belong to. A refresh starts the lists again. */
  forOverview: string
  tokens: TokenHolding[]
  tokensCursor: string | null | undefined
  activity: ActivityItem[]
  activityCursor: string | null | undefined
}

const EMPTY: Extra = { forOverview: '', tokens: [], tokensCursor: undefined, activity: [], activityCursor: undefined }

function codeOf(error: unknown): ErrorCode {
  return error instanceof ApiError && error.code ? error.code : 'provider_unavailable'
}

/**
 * The one hook behind the Dashboard and the Wallets page. It reads the connected wallet, asks the Meridian API for the
 * overview of that address on Base Sepolia, and keeps the extra pages ("load more") on top of it. Both screens share the same
 * query, so opening the second one does not call the API again.
 */
export function useWalletOverview() {
  const wallet = useWallet()
  const queryClient = useQueryClient()
  const address: Address | undefined = wallet.address
  const enabled = !!address && (wallet.network === 'supported' || wallet.network === 'unknown')
  const queryKey = ['wallet-overview', SUPPORTED_CHAIN.key, address?.toLowerCase()] as const

  const query = useQuery({
    queryKey,
    enabled,
    queryFn: () => fetchOverview(address as Address),
    staleTime: 20_000,
    retry: false,
    refetchOnWindowFocus: false,
  })

  const [refreshing, setRefreshing] = useState(false)
  const [extra, setExtra] = useState<Extra>(EMPTY)
  const [loadingMore, setLoadingMore] = useState<'tokens' | 'activity' | null>(null)
  const [moreError, setMoreError] = useState<ErrorCode | null>(null)

  const state = deriveViewState({ network: wallet.network, chainId: wallet.chainId, query })
  const overview = state.kind === 'ready' ? state.overview : undefined
  const mine = overview && extra.forOverview === overview.generatedAt ? extra : EMPTY

  const refresh = async () => {
    if (!address || refreshing) return
    setRefreshing(true)
    setMoreError(null)
    try {
      queryClient.setQueryData(queryKey, await fetchOverview(address, { refresh: true }))
    } catch {
      // The old data stays on screen. The next automatic read will try again.
    } finally {
      setRefreshing(false)
    }
  }

  const tokenBase = overview?.tokens.status === 'ok' ? overview.tokens.data : null
  const activityBase = overview?.activity.status === 'ok' ? overview.activity.data : null
  const tokensCursor = mine.tokensCursor === undefined ? (tokenBase?.nextCursor ?? null) : mine.tokensCursor
  const activityCursor = mine.activityCursor === undefined ? (activityBase?.nextCursor ?? null) : mine.activityCursor

  const loadMoreTokens = async () => {
    if (!address || !overview || !tokensCursor || loadingMore) return
    setLoadingMore('tokens')
    setMoreError(null)
    try {
      const page = await fetchTokensPage(address, tokensCursor)
      if (page.status !== 'ok') return setMoreError(page.error.code)
      setExtra({ ...mine, forOverview: overview.generatedAt, tokens: [...mine.tokens, ...page.data.items], tokensCursor: page.data.nextCursor })
    } catch (error) {
      setMoreError(codeOf(error))
    } finally {
      setLoadingMore(null)
    }
  }

  const loadMoreActivity = async () => {
    if (!address || !overview || !activityCursor || loadingMore) return
    setLoadingMore('activity')
    setMoreError(null)
    try {
      const page = await fetchActivityPage(address, activityCursor)
      if (page.status !== 'ok') return setMoreError(page.error.code)
      setExtra({ ...mine, forOverview: overview.generatedAt, activity: appendActivity(mine.activity, page.data.items), activityCursor: page.data.nextCursor })
    } catch (error) {
      setMoreError(codeOf(error))
    } finally {
      setLoadingMore(null)
    }
  }

  const seen = new Set<string>()
  const tokens = [...(tokenBase?.items ?? []), ...mine.tokens].filter((t) => (seen.has(t.contract) ? false : (seen.add(t.contract), true)))
  const activity = appendActivity(activityBase?.items ?? [], mine.activity)

  return {
    wallet,
    state: state.kind === 'ready' ? { ...state, refreshing: state.refreshing || refreshing } : state,
    refresh,
    tokens: { items: tokens, hasMore: !!tokensCursor, loadMore: loadMoreTokens, loading: loadingMore === 'tokens' },
    activity: { items: activity, hasMore: !!activityCursor, loadMore: loadMoreActivity, loading: loadingMore === 'activity' },
    moreError,
  }
}
