import { useCallback, useRef, useState } from 'react'
import { fetchPrices } from '@/services/network'
import { networkByKey, parseNetworkAddress } from '@/shared/networks'
import { consolidate } from './engine'
import { pool, readOne } from './fetch'
import type { NetworkPrices, Portfolio, PriceBook, SavedWallet, WalletNetworkInput } from './model'
import { applyResult, inputsFor, timesOf, type ReadsMap } from './reads'
import { addressProblem, normalize } from './store'

/**
 * A look at one public address on the networks the person chose, with nothing stored and nothing asked of a wallet. The result can
 * then be followed. It uses the same readers, the same pacing and the same rules as the followed addresses.
 */
export type LookupProblem = 'invalid-address' | 'wrong-network' | 'no-network'
export type Lookup =
  | { status: 'idle' }
  | { status: 'reading'; wallet: SavedWallet }
  | { status: 'done'; wallet: SavedWallet; portfolio: Portfolio | null; reads: ReadsMap; at: string }

/** The first problem of an address for the chosen networks, in the terms of each network's own format, or null. Nothing is read before this passes. */
export function checkLookup(address: string, networkKeys: string[]): LookupProblem | null {
  if (address.trim() === '') return 'invalid-address'
  if (networkKeys.length === 0) return 'no-network'
  for (const k of networkKeys) {
    const p = addressProblem(k, address)
    if (p) return p
  }
  return null
}

export function useLookup() {
  const [state, setStateRaw] = useState<Lookup>({ status: 'idle' })
  const latest = useRef<Lookup>({ status: 'idle' })
  const setState = useCallback((next: Lookup) => {
    latest.current = next
    setStateRaw(next)
  }, [])
  const token = useRef(0)

  const read = useCallback(async (wallet: SavedWallet, only: string[] | null, previous: ReadsMap) => {
    const my = ++token.current
    const got: WalletNetworkInput[] = []
    const targets = wallet.networks.filter((k) => !only || only.includes(k))
    await pool(
      targets.map((k) => async () => {
        const net = networkByKey(k)
        if (!net) return
        const input = await readOne(wallet, net).catch(() => null)
        if (input && my === token.current) got.push(input)
      }),
      3,
    )
    const at = new Date().toISOString()
    const reads = got.reduce((acc, input) => applyResult(acc, input, at), previous)
    const prices: PriceBook = {}
    const ids = new Map<string, Set<string>>()
    for (const k of wallet.networks) {
      const p = reads[`${wallet.id}|${k}`]
      const set = new Set<string>(['native'])
      for (const t of p?.tokens.data?.items ?? []) set.add(t.id)
      for (const x of p?.positions.data?.positions ?? []) set.add(x.assetId)
      ids.set(k, set)
    }
    await pool(
      [...ids.entries()].map(([k, set]) => async () => {
        const net = networkByKey(k)
        const book: NetworkPrices = net?.environment === 'testnet' ? { status: 'test-network', quotes: {} } : { status: 'ok', quotes: {} }
        if (book.status === 'ok') {
          try {
            const list = [...set]
            for (let at = 0; at < list.length; at += 40) Object.assign(book.quotes, (await fetchPrices(k, list.slice(at, at + 40))).quotes)
          } catch {
            book.status = 'error'
          }
        }
        prices[k] = book
      }),
      3,
    )
    if (my !== token.current) return
    const inputs = inputsFor([wallet], reads)
    setState({ status: 'done', wallet, reads, at: new Date().toISOString(), portfolio: inputs.length ? consolidate([wallet], inputs, prices, new Date(), timesOf([wallet], reads)) : null })
  }, [setState])

  const start = useCallback(
    (address: string, networks: string[]): LookupProblem | null => {
      const problem = checkLookup(address, networks)
      if (problem) return problem
      const first = networkByKey(networks[0] ?? '')
      const parsed = first ? parseNetworkAddress(first, address) : null
      if (!first || !parsed) return 'invalid-address'
      const wallet: SavedWallet = { id: 'lookup', label: 'Lookup', origin: 'manual', included: true, family: first.family, address: normalize(first.family, parsed), networks: [...new Set(networks)], addedAt: new Date().toISOString() }
      setState({ status: 'reading', wallet })
      void read(wallet, null, {})
      return null
    },
    [read, setState],
  )
  const retry = useCallback(
    (networkKey: string) => {
      const s = latest.current
      if (s.status !== 'done') return
      setState({ status: 'reading', wallet: s.wallet })
      void read(s.wallet, [networkKey], s.reads)
    },
    [read, setState],
  )
  const clear = useCallback(() => {
    token.current++
    setState({ status: 'idle' })
  }, [setState])
  return { state, start, retry, clear }
}
