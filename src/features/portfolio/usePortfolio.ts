import { useCallback, useEffect, useMemo, useRef } from 'react'
import { consolidate } from './engine'
import type { Portfolio, SavedWallet } from './model'
import { inputsFor, timesOf, useReads } from './reads'
import { hasPrices, priceBook, refreshPrices, refreshWallets, useBusy, usePriceVersion, useSettled } from './refresh'
import { saveSnapshot, snapshotOf } from './snapshots'
import { includedOf, walletsKey } from './store'

/** How old a reading may be before a visit reads it again by itself. */
const AUTO_MS = 10 * 60_000

/**
 * The portfolio of the included addresses, built from the last good readings of each address on each network. Opening the page
 * reads what is missing or old, once; after that nothing refreshes by itself, and every reading is as old as its time says.
 * A snapshot for the history is kept when a batch of readings finishes.
 */
export function usePortfolio(wallets: SavedWallet[]) {
  const reads = useReads()
  const priceVersion = usePriceVersion()
  const busy = useBusy()
  const settled = useSettled()
  const key = walletsKey(wallets)
  const included = useMemo(() => includedOf(wallets), [wallets])

  const data: Portfolio | null = useMemo(() => {
    const inputs = inputsFor(wallets, reads)
    if (inputs.length === 0) return null
    return consolidate(included, inputs, priceBook(), new Date(), timesOf(wallets, reads))
    // priceVersion makes the portfolio follow the prices when they arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallets, included, reads, priceVersion])

  // The first reading of a visit: only pairs that were never read or are old, and only once per visit.
  const started = useRef(new Set<string>())
  useEffect(() => {
    const now = Date.now()
    const need = included.flatMap((w) => w.networks.map((k) => ({ walletId: w.id, networkKey: k }))).filter((p) => {
      const id = `${p.walletId}|${p.networkKey}`
      if (started.current.has(id)) return false
      const r = reads[id]
      const at = r?.balance.at ? Date.parse(r.balance.at) : 0
      return now - at > AUTO_MS
    })
    // Readings that are already fresh (kept from before, or from a look-up that was just followed) still need their prices once per visit.
    if (need.length === 0) {
      if (included.some((w) => w.networks.some((k) => !hasPrices(k)))) void refreshPrices(wallets)
      return
    }
    for (const p of need) started.current.add(`${p.walletId}|${p.networkKey}`)
    void refreshWallets(wallets)
    // `reads` is read once per set of wallets on purpose: a refresh must not trigger itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const lastSettled = useRef(settled)
  useEffect(() => {
    if (settled !== lastSettled.current) {
      lastSettled.current = settled
      if (data && data.holdings.length > 0) saveSnapshot(snapshotOf(data, key))
    }
  }, [settled, data, key])

  const refreshAll = useCallback(() => refreshWallets(wallets), [wallets])
  const refreshOne = useCallback((walletId: string, networkKey?: string) => refreshWallets(wallets, { walletId, networkKey }), [wallets])
  return { data, busy, refreshAll, refreshOne, hasData: data !== null }
}
