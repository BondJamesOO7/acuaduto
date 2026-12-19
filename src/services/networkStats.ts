import { api } from './api'
import type { NetworkStatsResponse, StatsSection } from '@/shared/networkStats'

/**
 * The frontend side of network intelligence. It sends a network and a section, and nothing about any wallet: the answer is about
 * the whole chain and is the same for everybody.
 */
export function fetchNetworkStats(network: string, section: StatsSection): Promise<NetworkStatsResponse> {
  const params = new URLSearchParams({ network, section })
  return api<NetworkStatsResponse>(`network/account?${params.toString()}`)
}
