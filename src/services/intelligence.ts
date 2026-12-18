import { api } from './api'
import type { Address } from '@/shared/wallet'
import type { ApiOk, AskData, FindingDetail, OverviewData, StatusData } from '@/shared/intelligence/product/types'

/**
 * The frontend side of the Intelligence API. Screens call these functions through hooks and never read a source or build a
 * prompt. The network is always Base Sepolia (the server enforces it). Reading never reaches a model: only `ask` can, and the
 * server decides whether it does.
 */
const CHAIN = 'base-sepolia'

export function fetchIntelligence(address: Address, options: { refresh?: boolean } = {}): Promise<ApiOk<OverviewData>> {
  const params = new URLSearchParams({ address, chain: CHAIN })
  if (options.refresh) params.set('refresh', '1')
  return api<ApiOk<OverviewData>>(`intelligence/overview?${params.toString()}`)
}

export function fetchFindingDetail(address: Address, id: string): Promise<ApiOk<FindingDetail>> {
  return api<ApiOk<FindingDetail>>(`intelligence/finding?${new URLSearchParams({ address, chain: CHAIN, id }).toString()}`)
}

export function fetchIntelligenceStatus(): Promise<{ data: StatusData }> {
  return api<{ data: StatusData }>('intelligence/status')
}

export interface AskInput {
  /** The network key. Base Sepolia when omitted. */
  chain?: string
  address: Address
  question?: string
  kind?: 'overview' | 'question' | 'explain'
  findingId?: string
}

export function askAssistant(input: AskInput): Promise<ApiOk<AskData>> {
  return api<ApiOk<AskData>>('intelligence/ask', { method: 'POST', body: JSON.stringify({ chain: CHAIN, ...input }) })
}
