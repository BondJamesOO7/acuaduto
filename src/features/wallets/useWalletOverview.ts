import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTarget } from '@/features/network/selection'
import { appendActivity } from '@/shared/activity'
import { ApiError } from '@/services/api'
import { fetchActivityPage, fetchOverview, fetchTokensPage } from '@/services/wallet'
import { SUPPORTED_CHAIN, type Address, type ErrorCode } from '@/shared/wallet'
import { EMPTY_PAGES, mergeTokens, ownerKey, pagesFor, withActivityPage, withTokensPage, type PageState } from './pages'
import { deriveViewState } from './state'

function codeOf(error: unknown): ErrorCode {
  return error instanceof ApiError && error.code ? (error.code as ErrorCode) : 'provider_unavailable'
}

interface Busy {
  owner: string
  refreshing: boolean
  refreshError: ErrorCode | null
  loadingMore: 'tokens' | 'activity' | null
  moreError: ErrorCode | null
}

/**
 * The one hook behind the Dashboard and the Wallets page. It reads the connected wallet, asks the Meridian API for the
 * overview of that address on Base Sepolia, and keeps the extra pages ("load more") on top of it. Both screens share the same
 * query, so opening the second one does not call the API again.
 *
 * Wallet or network changes: every piece of state is tied to the wallet and network it was loaded for (`owner`). Data and
 * progress of a previous wallet are never shown for the new one, and an answer that arrives late for a previous wallet is
 * dropped. Refresh and "load more" cannot run twice at once.
 */
export function useWalletOverview() {
  const wallet = useTarget()
  const queryClient = useQueryClient()
  const address: Address | undefined = wallet.address
  const owner = ownerKey(address, wallet.chainId)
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

  const [pages, setPages] = useState<PageState>(EMPTY_PAGES)
  const [busy, setBusy] = useState<Busy>({ owner: '', refreshing: false, refreshError: null, loadingMore: null, moreError: null })
  const currentOwner = useRef(owner)
  const running = useRef(false)
  useEffect(() => {
    currentOwner.current = owner
    running.current = false
  }, [owner])

  const mine: Busy = busy.owner === owner ? busy : { owner, refreshing: false, refreshError: null, loadingMore: null, moreError: null }
  const patch = (forOwner: string, change: Partial<Busy>) => setBusy((b) => ({ ...(b.owner === forOwner ? b : { owner: forOwner, refreshing: false, refreshError: null, loadingMore: null, moreError: null }), ...change }))

  const base = deriveViewState({ network: wallet.network, chainId: wallet.chainId, query })
  const overview = base.kind === 'ready' ? base.overview : undefined
  const stamp = overview?.generatedAt ?? ''
  const extra = pagesFor(pages, owner, stamp)

  /** Fetches a new reading from the API, bypassing the short cache. The previous data stays on screen meanwhile and when it fails. */
  const refresh = async () => {
    if (!address || running.current || mine.refreshing) return
    running.current = true
    const forOwner = owner
    patch(forOwner, { refreshing: true, refreshError: null, moreError: null })
    try {
      const fresh = await fetchOverview(address, { refresh: true })
      if (currentOwner.current !== forOwner) return
      queryClient.setQueryData(queryKey, fresh)
      patch(forOwner, { refreshing: false })
    } catch (error) {
      if (currentOwner.current === forOwner) patch(forOwner, { refreshing: false, refreshError: codeOf(error) })
    } finally {
      if (currentOwner.current === forOwner) running.current = false
    }
  }

  const tokenBase = overview?.tokens.status === 'ok' ? overview.tokens.data : null
  const activityBase = overview?.activity.status === 'ok' ? overview.activity.data : null
  const tokensCursor = extra.tokensCursor === undefined ? (tokenBase?.nextCursor ?? null) : extra.tokensCursor
  const activityCursor = extra.activityCursor === undefined ? (activityBase?.nextCursor ?? null) : extra.activityCursor

  const loadMore = async (kind: 'tokens' | 'activity') => {
    const cursor = kind === 'tokens' ? tokensCursor : activityCursor
    if (!address || !overview || !cursor || running.current || mine.loadingMore) return
    running.current = true
    const forOwner = owner
    patch(forOwner, { loadingMore: kind, moreError: null })
    try {
      if (kind === 'tokens') {
        const page = await fetchTokensPage(address, cursor)
        if (currentOwner.current !== forOwner) return
        if (page.status !== 'ok') return patch(forOwner, { loadingMore: null, moreError: page.error.code })
        setPages((p) => withTokensPage(p, forOwner, stamp, page.data))
      } else {
        const page = await fetchActivityPage(address, cursor)
        if (currentOwner.current !== forOwner) return
        if (page.status !== 'ok') return patch(forOwner, { loadingMore: null, moreError: page.error.code })
        setPages((p) => withActivityPage(p, forOwner, stamp, page.data))
      }
      patch(forOwner, { loadingMore: null })
    } catch (error) {
      if (currentOwner.current === forOwner) patch(forOwner, { loadingMore: null, moreError: codeOf(error) })
    } finally {
      if (currentOwner.current === forOwner) running.current = false
    }
  }

  return {
    wallet,
    state: base.kind === 'ready' ? { ...base, refreshing: base.refreshing || mine.refreshing } : base,
    refresh,
    refreshError: mine.refreshError,
    tokens: { items: mergeTokens(tokenBase?.items ?? [], extra.tokens), hasMore: !!tokensCursor, loadMore: () => void loadMore('tokens'), loading: mine.loadingMore === 'tokens' },
    activity: { items: appendActivity(activityBase?.items ?? [], extra.activity), hasMore: !!activityCursor, loadMore: () => void loadMore('activity'), loading: mine.loadingMore === 'activity' },
    moreError: mine.moreError,
  }
}
