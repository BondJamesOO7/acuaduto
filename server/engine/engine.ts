import type { Address } from '../../src/shared/address.js'
import { toDecimalString } from '../../src/shared/units.js'
import { SUPPORTED_CHAIN, type ActivityData, type ActivityItem, type NativeBalance, type Section, type SectionError, type SourceId, type TokensData, type WalletOverview } from '../../src/shared/wallet.js'
import { TtlCache } from './cache.js'
import { decodeActivityCursor, decodeTokensCursor, encodeCursor, type CursorParams } from './cursor.js'
import { EngineError, toSectionError } from './errors.js'
import { mergeActivity, normalizeTransactionsPage, normalizeTransfersPage } from './normalize/activity.js'
import { normalizeTokensPage } from './normalize/tokens.js'
import type { BlockscoutPort } from './providers/blockscout.js'
import type { RpcPort } from './rpc.js'

export interface EngineDeps {
  rpc: RpcPort
  /** Null when the indexer is turned off. Tokens and activity then report "provider_disabled" and the balance still works. */
  blockscout: BlockscoutPort | null
  now?: () => number
}

/** Normalized indexer rows of one activity page, kept apart (transactions, and token transfer events). */
export interface ActivityParts {
  transactions: ActivityItem[]
  transfers: ActivityItem[]
  dropped: number
  complete: boolean
  nextCursor: string | null
  warnings: SectionError[]
}

export interface ReadOptions {
  refresh?: boolean
}

/** How long each kind of data may be served from memory. Errors are remembered briefly so an outage is not hammered. */
export const TTL = { balanceMs: 15_000, tokensMs: 60_000, activityMs: 30_000, errorMs: 10_000, minRefreshMs: 5_000 } as const


export function createWalletEngine(deps: EngineDeps) {
  const now = deps.now ?? Date.now
  const cache = new TtlCache<unknown>(500, now)

  async function section<T>(source: SourceId, key: string, ttlMs: number, refresh: boolean | undefined, load: () => Promise<T>): Promise<Section<T>> {
    const result = await cache.getOrLoad(key, { ttlMs, errorTtlMs: TTL.errorMs, refresh, minRefreshMs: TTL.minRefreshMs }, load)
    const fetchedAt = new Date(result.at).toISOString()
    if (result.ok) return { status: 'ok', source, fetchedAt, cached: result.cached, data: result.value as T, ...(result.staleError !== undefined ? { stale: toSectionError(result.staleError) } : {}) }
    return { status: 'error', source, fetchedAt, cached: result.cached, error: toSectionError(result.error) }
  }

  const prefix = (address: Address) => `${SUPPORTED_CHAIN.id}:${address.toLowerCase()}`

  function getNativeBalance(address: Address, options: ReadOptions = {}): Promise<Section<NativeBalance>> {
    return section('rpc', `${prefix(address)}:balance`, TTL.balanceMs, options.refresh, async () => {
      const wei = await deps.rpc.getBalance(address)
      return { symbol: 'ETH', decimals: 18, raw: wei.toString(), formatted: toDecimalString(wei, 18) } satisfies NativeBalance
    })
  }

  async function getTokens(address: Address, options: ReadOptions & { cursor?: string } = {}): Promise<Section<TokensData>> {
    const params = options.cursor ? decodeTokensCursor(options.cursor) : null
    return await section('blockscout', `${prefix(address)}:tokens:${options.cursor ?? ''}`, TTL.tokensMs, options.refresh, async () => {
      if (!deps.blockscout) throw new EngineError('provider_disabled')
      const page = normalizeTokensPage(await deps.blockscout.listTokens(address, params))
      return { items: page.items, dropped: page.dropped, complete: page.next === null, nextCursor: page.next ? encodeCursor(page.next) : null } satisfies TokensData
    })
  }

  /**
   * The two indexer lists exactly as normalized, before they are merged for a screen. This is what is cached; the merged list
   * is derived from it, so the screens and the Intelligence Core share one reading and one provider call.
   */
  async function getActivityParts(address: Address, options: ReadOptions & { cursor?: string } = {}): Promise<Section<ActivityParts>> {
    const cursor = options.cursor ? decodeActivityCursor(options.cursor) : null
    return await section('blockscout', `${prefix(address)}:activity:${options.cursor ?? ''}`, TTL.activityMs, options.refresh, async () => {
      const port = deps.blockscout
      if (!port) throw new EngineError('provider_disabled')
      const explorer = SUPPORTED_CHAIN.explorerUrl
      // Each list is read on its own, so one failing does not hide the other.
      const [txs, transfers] = await Promise.allSettled([
        cursor && !cursor.t ? Promise.resolve(null) : port.listTransactions(address, cursor?.t ?? null).then((p) => normalizeTransactionsPage(p, address, explorer)),
        cursor && !cursor.r ? Promise.resolve(null) : port.listTokenTransfers(address, cursor?.r ?? null).then((p) => normalizeTransfersPage(p, address, explorer)),
      ])
      if (txs.status === 'rejected' && transfers.status === 'rejected') throw txs.reason
      const warnings: SectionError[] = []
      if (txs.status === 'rejected') warnings.push(toSectionError(txs.reason))
      if (transfers.status === 'rejected') warnings.push(toSectionError(transfers.reason))
      const t = txs.status === 'fulfilled' ? txs.value : null
      const r = transfers.status === 'fulfilled' ? transfers.value : null
      const nextT: CursorParams | null = t?.next ?? null
      const nextR: CursorParams | null = r?.next ?? null
      return {
        transactions: t?.items ?? [],
        transfers: r?.items ?? [],
        dropped: (t?.dropped ?? 0) + (r?.dropped ?? 0),
        // A failed list means history is missing, so it is never "complete".
        complete: warnings.length === 0 && !nextT && !nextR,
        nextCursor: nextT || nextR ? encodeCursor({ t: nextT, r: nextR }) : null,
        warnings,
      } satisfies ActivityParts
    })
  }

  /** The activity as a screen shows it: the two lists merged into one, newest first. */
  async function getActivity(address: Address, options: ReadOptions & { cursor?: string } = {}): Promise<Section<ActivityData>> {
    const parts = await getActivityParts(address, options)
    if (parts.status === 'error') return parts
    const { transactions, transfers, ...rest } = parts.data
    return { ...parts, data: { ...rest, items: mergeActivity(transactions, transfers) } }
  }

  async function getOverview(address: Address, options: ReadOptions = {}): Promise<WalletOverview> {
    const [nativeBalance, tokens, activity] = await Promise.all([getNativeBalance(address, options), getTokens(address, options), getActivity(address, options)])
    return {
      chain: { key: SUPPORTED_CHAIN.key, id: SUPPORTED_CHAIN.id, name: SUPPORTED_CHAIN.name },
      address,
      generatedAt: new Date(now()).toISOString(),
      nativeBalance,
      tokens,
      activity,
      notes: { testnet: true, noPrices: true, historyMayBeIncomplete: true },
    }
  }

  /**
   * Forgets what is cached for one wallet (balance, every tokens page, every activity page), so the next read goes to the
   * sources. Cache keys are `<chain id>:<address>:balance`, `...:tokens:<cursor>` and `...:activity:<cursor>`.
   */
  const invalidate = (address: Address): number => cache.deletePrefix(`${prefix(address)}:`)

  return { getNativeBalance, getTokens, getActivity, getActivityParts, getOverview, invalidate, clearCache: () => cache.clear() }
}

export type WalletEngine = ReturnType<typeof createWalletEngine>
