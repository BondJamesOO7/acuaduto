import { api } from './api'
import type { NetworkSectionName, NetworkSectionResponse } from '@/shared/networkData'

/** The frontend side of the network reader: one section of one account on one (non Base Sepolia) network. */
export function fetchNetworkSection(network: string, address: string, section: NetworkSectionName, options: { cursor?: string | null; refresh?: boolean } = {}): Promise<NetworkSectionResponse<unknown>> {
  const params = new URLSearchParams({ network, address, section })
  if (options.cursor) params.set('cursor', options.cursor)
  if (options.refresh) params.set('refresh', '1')
  return api<NetworkSectionResponse<unknown>>(`network/account?${params.toString()}`)
}
