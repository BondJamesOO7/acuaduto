import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTarget } from '@/features/network/selection'
import type { NetworkState } from '@/lib/wallet'
import { fetchIntelligence } from '@/services/intelligence'
import { ApiError } from '@/services/api'
import type { ApiMeta, OverviewData } from '@/shared/intelligence/product/types'
import type { Address } from '@/shared/wallet'

/** What the intelligence screens show, decided in one place (pure, so it can be tested without a browser). */
export type IntelligenceState =
  | { kind: 'disconnected' }
  | { kind: 'unsupported-network'; chainId?: number }
  | { kind: 'loading' }
  | { kind: 'error'; code: string }
  /** `stale`: the last update failed, so what is shown is older. `refreshing`: an update is running. */
  | { kind: 'ready'; data: OverviewData; meta: ApiMeta; refreshing: boolean; stale: boolean }

export interface IntelligenceQueryLike {
  isError: boolean
  isFetching: boolean
  data: { data: OverviewData; meta: ApiMeta } | undefined
  error: unknown
}

export function deriveIntelligenceState(input: { network: NetworkState; chainId?: number; query: IntelligenceQueryLike }): IntelligenceState {
  const { network, query } = input
  if (network === 'none') return { kind: 'disconnected' }
  if (network === 'unsupported') return { kind: 'unsupported-network', chainId: input.chainId }
  if (query.data) return { kind: 'ready', data: query.data.data, meta: query.data.meta, refreshing: query.isFetching, stale: query.isError }
  if (query.isError) return { kind: 'error', code: query.error instanceof ApiError && query.error.code ? query.error.code : 'unknown' }
  return { kind: 'loading' }
}

export const intelligenceKey = (address: string | undefined) => ['intelligence', 'base-sepolia', address?.toLowerCase() ?? ''] as const

/**
 * The one source of intelligence for every module. All modules use the same query key, so opening Dashboard, Wallets, Alerts,
 * Discover or Projects never repeats the request, and a refresh in one is seen by all. The key contains the wallet, so a late
 * answer for a wallet you have left can only land under that wallet's key and never on the one on screen.
 */
export function useIntelligence() {
  const wallet = useTarget()
  const queryClient = useQueryClient()
  const address: Address | undefined = wallet.address
  const enabled = Boolean(address) && (wallet.network === 'supported' || wallet.network === 'unknown')
  const query = useQuery({
    queryKey: intelligenceKey(address),
    enabled,
    queryFn: () => fetchIntelligence(address as Address),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const state = deriveIntelligenceState({ network: wallet.network, chainId: wallet.chainId, query })

  const running = useRef(false)
  const owner = `${wallet.chainId ?? ''}:${address?.toLowerCase() ?? ''}`
  const currentOwner = useRef(owner)
  const [busy, setBusy] = useState<{ owner: string; error: string | null; active: boolean }>({ owner: '', error: null, active: false })
  useEffect(() => {
    currentOwner.current = owner
    running.current = false
  }, [owner])

  /** An explicit update: reads the sources again (through the server cache) and replaces what is shown. Never overlaps itself. */
  const refresh = async (): Promise<void> => {
    if (!address || running.current) return
    running.current = true
    const forOwner = owner
    setBusy({ owner: forOwner, error: null, active: true })
    try {
      const fresh = await fetchIntelligence(address, { refresh: true })
      queryClient.setQueryData(intelligenceKey(address), fresh)
      if (currentOwner.current === forOwner) setBusy({ owner: forOwner, error: null, active: false })
    } catch (error) {
      if (currentOwner.current === forOwner) setBusy({ owner: forOwner, error: error instanceof ApiError && error.code ? error.code : 'unknown', active: false })
    } finally {
      if (currentOwner.current === forOwner) running.current = false
    }
  }
  const mine = busy.owner === owner
  return { state, refresh, refreshing: mine && busy.active, refreshError: mine ? busy.error : null, address }
}
