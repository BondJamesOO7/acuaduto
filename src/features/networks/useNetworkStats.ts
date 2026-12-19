import { useQuery } from '@tanstack/react-query'
import { fetchNetworkStats } from '@/services/networkStats'
import type { StatsSection } from '@/shared/networkStats'
import type { NetworkDef } from '@/shared/networks'

/** Network-wide readings of one network. The key holds the network and the section only: no wallet, no address. */
export function useNetworkStats(net: NetworkDef, section: StatsSection, enabled = true) {
  return useQuery({
    queryKey: ['network-stats', net.scope, section],
    queryFn: () => fetchNetworkStats(net.key, section),
    enabled,
    staleTime: section === 'network' ? 45_000 : 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
