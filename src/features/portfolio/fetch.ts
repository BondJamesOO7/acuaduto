import { fetchNetworkSection, fetchPositions, fetchPrices } from '@/services/network'
import { fetchOverview } from '@/services/wallet'
import type { NativeAmount, NativeToken, NSection } from '@/shared/networkData'
import type { PositionsData } from '@/shared/portfolioData'
import { hasCapability, networkByKey, type NetworkDef } from '@/shared/networks'
import type { Address } from '@/shared/wallet'
import { consolidate } from './engine'
import type { NetworkPrices, Portfolio, PriceBook, Read, SavedWallet, WalletNetworkInput } from './model'

const codeOf = (e: unknown): string => (typeof e === 'object' && e !== null && 'code' in e && typeof e.code === 'string' ? e.code : 'provider_unavailable')

const fromSection = <T,>(s: NSection<T>): Read<T> => (s.status === 'ok' ? { status: 'ok', data: s.data } : s.status === 'unsupported' ? { status: 'unsupported', reason: s.reason } : { status: 'error', code: s.error.code })

/** Runs the jobs with a few at a time, so one visit does not make the public sources refuse everything. */
export async function pool<T>(jobs: Array<() => Promise<T>>, width = 4): Promise<T[]> {
  const out: T[] = new Array<T>(jobs.length)
  let next = 0
  const worker = async () => {
    for (;;) {
      const i = next++
      const job = jobs[i]
      if (!job) return
      out[i] = await job()
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, worker))
  return out
}

const POSITION_NETWORKS = new Set(['hyperevm', 'sui', 'cardano', 'ton', 'tron', 'near'])

export async function readOne(wallet: SavedWallet, net: NetworkDef): Promise<WalletNetworkInput> {
  const base = { walletId: wallet.id, networkKey: net.key }
  if (net.key === 'base-sepolia') {
    // The test network with the richer engine: its balance and tokens come from the wallet endpoints.
    try {
      const o = await fetchOverview(wallet.address as Address)
      const balance: Read<NativeAmount> = o.nativeBalance.status === 'ok' ? { status: 'ok', data: { raw: o.nativeBalance.data.raw, decimals: 18, symbol: 'ETH' } } : { status: 'error', code: o.nativeBalance.error.code }
      const tokens: Read<{ items: NativeToken[]; more: boolean }> =
        o.tokens.status === 'ok'
          ? { status: 'ok', data: { items: o.tokens.data.items.map((t) => ({ id: t.contract, symbol: t.symbol, name: t.name, raw: t.raw, decimals: t.decimals, explorerUrl: null })), more: !o.tokens.data.complete } }
          : { status: 'error', code: o.tokens.error.code }
      return { ...base, balance, tokens, positions: { status: 'unsupported', reason: 'none' } }
    } catch (e) {
      const code = codeOf(e)
      return { ...base, balance: { status: 'error', code }, tokens: { status: 'error', code }, positions: { status: 'skipped' } }
    }
  }
  const balanceJob = fetchNetworkSection(net.key, wallet.address, 'balance').then((r) => fromSection(r.result as NSection<NativeAmount>), (e): Read<NativeAmount> => ({ status: 'error', code: codeOf(e) }))
  const tokensJob: Promise<Read<{ items: NativeToken[]; more: boolean }>> = hasCapability(net, 'tokens')
    ? fetchNetworkSection(net.key, wallet.address, 'tokens').then(
        (r) => {
          const s = r.result as NSection<{ items: NativeToken[]; nextCursor: string | null }>
          return s.status === 'ok' ? { status: 'ok' as const, data: { items: s.data.items, more: s.data.nextCursor !== null } } : fromSection(s as NSection<never>)
        },
        (e): Read<{ items: NativeToken[]; more: boolean }> => ({ status: 'error', code: codeOf(e) }),
      )
    : Promise.resolve({ status: 'unsupported', reason: 'none' })
  const positionsJob: Promise<Read<PositionsData>> = POSITION_NETWORKS.has(net.key)
    ? fetchPositions(net.key, wallet.address).then((r) => fromSection(r.result), (e): Read<PositionsData> => ({ status: 'error', code: codeOf(e) }))
    : Promise.resolve({ status: 'unsupported', reason: 'none' })
  const [balance, tokens, positions] = await Promise.all([balanceJob, tokensJob, positionsJob])
  return { ...base, balance, tokens, positions }
}

/** Reads every followed address on every network it is followed on, and then prices what was found. Reads fail one at a time. */
export async function readPortfolio(wallets: SavedWallet[], now = new Date()): Promise<Portfolio & { prices: PriceBook }> {
  const jobs: Array<() => Promise<WalletNetworkInput>> = []
  for (const w of wallets) for (const key of w.networks) {
    const net = networkByKey(key)
    if (net) jobs.push(() => readOne(w, net))
  }
  const inputs = await pool(jobs, 4)
  const ids = new Map<string, Set<string>>()
  for (const i of inputs) {
    const set = ids.get(i.networkKey) ?? new Set<string>(['native'])
    if (i.tokens.status === 'ok') for (const t of i.tokens.data.items) set.add(t.id)
    if (i.positions.status === 'ok') for (const p of i.positions.data.positions) set.add(p.assetId)
    ids.set(i.networkKey, set)
  }
  const prices: PriceBook = {}
  await pool(
    [...ids.entries()].map(([key, set]) => async () => {
      const net = networkByKey(key)
      if (net?.environment === 'testnet') {
        prices[key] = { status: 'test-network', quotes: {} }
        return
      }
      const list = [...set]
      const book: NetworkPrices = { status: 'ok', quotes: {} }
      try {
        for (let at = 0; at < list.length; at += 40) Object.assign(book.quotes, (await fetchPrices(key, list.slice(at, at + 40))).quotes)
      } catch {
        book.status = 'error'
      }
      prices[key] = book
    }),
    3,
  )
  return { ...consolidate(wallets, inputs, prices, now), prices }
}
