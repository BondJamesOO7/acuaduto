import { api } from './api'
import type { ActivityData, Address, Section, TokensData, WalletOverview } from '@/shared/wallet'

/**
 * The frontend side of the Data Engine: typed calls to the Meridian API. A screen never talks to a provider or to the chain;
 * it calls these functions through a hook. The chain is always Base Sepolia, which the server enforces too.
 */
const CHAIN = 'base-sepolia'

function path(endpoint: string, address: Address, extra: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams({ address, chain: CHAIN })
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) params.set(k, v)
  return `wallet/${endpoint}?${params.toString()}`
}

export function fetchOverview(address: Address, options: { refresh?: boolean } = {}): Promise<WalletOverview> {
  return api<WalletOverview>(path('overview', address, { refresh: options.refresh ? '1' : undefined }))
}

export function fetchTokensPage(address: Address, cursor: string): Promise<Section<TokensData>> {
  return api<Section<TokensData>>(path('tokens', address, { cursor }))
}

export function fetchActivityPage(address: Address, cursor: string): Promise<Section<ActivityData>> {
  return api<Section<ActivityData>>(path('transactions', address, { cursor }))
}
