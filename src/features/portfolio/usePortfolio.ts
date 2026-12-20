import { useQuery } from '@tanstack/react-query'
import { readPortfolio } from './fetch'
import type { SavedWallet } from './model'
import { saveSnapshot, snapshotOf } from './snapshots'
import { walletsKey } from './store'

/**
 * The portfolio of the followed addresses. One reading fans out to every address and network, and a snapshot of the result is
 * kept in the browser for the history. Nothing refreshes by itself: the data is as old as its time says, and a person can read again.
 */
export function usePortfolio(wallets: SavedWallet[]) {
  const key = walletsKey(wallets)
  return useQuery({
    queryKey: ['portfolio', key],
    enabled: wallets.length > 0,
    staleTime: 2 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const p = await readPortfolio(wallets)
      saveSnapshot(snapshotOf(p, key))
      return p
    },
  })
}
