import { api } from './api'
import type { NetworkSectionName, NetworkSectionResponse, TokenCheckNetwork, TokenSecuritySummary } from '@/shared/networkData'
import type { PositionsResponse, PricesResponse } from '@/shared/portfolioData'

/** The frontend side of the network reader: one section of one account on one (non Base Sepolia) network. */
export function fetchNetworkSection(network: string, address: string, section: NetworkSectionName, options: { cursor?: string | null; refresh?: boolean } = {}): Promise<NetworkSectionResponse<unknown>> {
  const params = new URLSearchParams({ network, address, section })
  if (options.cursor) params.set('cursor', options.cursor)
  if (options.refresh) params.set('refresh', '1')
  return api<NetworkSectionResponse<unknown>>(`network/account?${params.toString()}`)
}

/** Prices of named assets of one network, in US dollars. Asks about assets, never about an address. */
export function fetchPrices(network: string, ids: string[]): Promise<PricesResponse> {
  const params = new URLSearchParams({ network, section: 'prices', ids: ids.join(',') })
  return api<PricesResponse>(`network/account?${params.toString()}`)
}

/** Staking and similar positions of one public address, from the network's own source. */
export function fetchPositions(network: string, address: string): Promise<PositionsResponse> {
  const params = new URLSearchParams({ network, address, section: 'positions' })
  return api<PositionsResponse>(`network/account?${params.toString()}`)
}

/** Basic checks of one token contract. Sends the network and the contract, never a wallet address. */
export function fetchTokenSecurity(network: TokenCheckNetwork, contract: string): Promise<{ results: { assetId: string; security: TokenSecuritySummary }[] }> {
  return api('network/token-security', { method: 'POST', body: JSON.stringify({ network, contracts: [contract] }) })
}
