import { parseAddress } from '../../src/shared/address.js'
import { lookupActiveChain, type ChainDescriptor } from '../../src/shared/intelligence/chain.js'
import { entityId } from '../../src/shared/intelligence/ids.js'
import { DATA_SCHEMA, type Capability, type DataResult, type SourceRef, type WalletDataSet } from '../../src/shared/intelligence/types.js'
import type { Section } from '../../src/shared/wallet.js'
import { decodeActivityCursor, decodeTokensCursor } from '../engine/cursor.js'
import type { WalletEngine } from '../engine/engine.js'
import { EngineError, SAFE_MESSAGES } from '../engine/errors.js'
import { mapActivity, mapBalance, mapTokens, party, type MapContext } from './canonical.js'
import type { SourceDescriptor, SourceRegistry } from './sources.js'

/**
 * The Data Intelligence Layer: the single, reusable way to obtain normalized data about a wallet.
 *
 *   caller (context engine, later engines, an API)
 *     -> validates the request (network, address, cursors)
 *     -> picks the source of each capability from the registry
 *     -> reads through the chain's engine (adapters, retries, cache, single flight, stale on failure)
 *     -> normalizes into canonical records with provenance
 *
 * It owns no cache and makes no calls of its own: it reads through the engine, so a screen and a later engine asking for the
 * same wallet share one cached reading and one provider call. A chain is added by registering a binding (its own engine and
 * sources); no other chain is enabled here.
 */
export interface ChainBinding {
  chain: ChainDescriptor
  engine: WalletEngine
}

export type WalletSection = 'nativeBalance' | 'tokens' | 'activity'

export interface WalletDataRequest {
  /** Registry key, CAIP-2 id or chain id. Only an active, bound chain is accepted. */
  chain: string | number
  address: string
  refresh?: boolean
  /** Opaque cursors exactly as returned in a previous dataset. */
  tokensCursor?: string
  activityCursor?: string
  /** Which parts to read. Default: all. */
  include?: WalletSection[]
}

export interface DataLayer {
  getWalletData(request: WalletDataRequest): Promise<WalletDataSet>
  /** Forgets the cached readings of one wallet on one chain, so the next read goes to the sources. */
  invalidateWallet(chain: string | number, address: string): number
  sources(): SourceDescriptor[]
  chains(): ChainDescriptor[]
}

export function createDataLayer(deps: { bindings: ChainBinding[]; registry: SourceRegistry; now?: () => number }): DataLayer {
  const now = deps.now ?? Date.now
  const bindings = new Map(deps.bindings.map((b) => [b.chain.key, b]))

  function bindingFor(chain: string | number): ChainBinding {
    const found = lookupActiveChain(chain)
    const binding = found.ok ? bindings.get(found.chain.key) : undefined
    if (!binding) throw new EngineError('unsupported_chain')
    return binding
  }

  function validated(request: WalletDataRequest) {
    const binding = bindingFor(request.chain)
    const address = parseAddress(request.address)
    if (!address) throw new EngineError('invalid_address')
    // Cursors are checked before any source is called. Only the right kind of cursor for each list is accepted.
    if (request.tokensCursor !== undefined) decodeTokensCursor(request.tokensCursor)
    if (request.activityCursor !== undefined) decodeActivityCursor(request.activityCursor)
    return { binding, address }
  }

  return {
    async getWalletData(request) {
      const { binding, address } = validated(request)
      const { chain, engine } = binding
      const include = new Set<WalletSection>(request.include ?? ['nativeBalance', 'tokens', 'activity'])
      const ctx: MapContext = {
        caip2: chain.caip2,
        chainEntity: entityId.chain(chain.caip2),
        wallet: party(chain.caip2, address),
        source: (capability: Capability): SourceRef => ({ id: deps.registry.select(capability, chain.key)?.id ?? 'none', capability }),
      }
      const unavailable = (capability: Capability) => deps.registry.select(capability, chain.key) === null
      const refresh = request.refresh

      // A capability with no source registered is reported as unavailable without calling anything.
      const disabled = <T>(sources: Capability[]): DataResult<T> => ({
        status: 'error',
        error: { code: 'provider_disabled', message: SAFE_MESSAGES.provider_disabled },
        provenance: { sources: sources.map(ctx.source), chain: ctx.chainEntity, subject: ctx.wallet.id, retrievedAt: null, derivation: 'direct', state: 'unavailable', warnings: [{ code: 'section-failed', detail: 'No source is registered for this capability on this chain.' }], cached: null },
      })
      const run = async <S, T>(capabilities: Capability[], read: () => Promise<Section<S>>, map: (s: Section<S>) => DataResult<T>): Promise<DataResult<T>> =>
        capabilities.some(unavailable) ? disabled<T>(capabilities) : map(await read())

      const [nativeBalance, tokens, activity] = await Promise.all([
        include.has('nativeBalance') ? run(['native-balance'], () => engine.getNativeBalance(address, { refresh }), (s) => mapBalance(s, ctx)) : null,
        include.has('tokens') ? run(['token-holdings'], () => engine.getTokens(address, { refresh, cursor: request.tokensCursor }), (s) => mapTokens(s, ctx)) : null,
        include.has('activity') ? run(['account-transactions', 'token-transfers'], () => engine.getActivityParts(address, { refresh, cursor: request.activityCursor }), (s) => mapActivity(s, ctx)) : null,
      ])
      return {
        schema: DATA_SCHEMA,
        chain: { id: ctx.chainEntity, key: chain.key, caip2: chain.caip2, name: chain.name },
        wallet: ctx.wallet,
        requestedAt: new Date(now()).toISOString(),
        nativeBalance,
        tokens,
        activity,
      }
    },
    invalidateWallet(chain, address) {
      const binding = bindingFor(chain)
      const parsed = parseAddress(address)
      if (!parsed) throw new EngineError('invalid_address')
      return binding.engine.invalidate(parsed)
    },
    sources: () => deps.registry.list(),
    chains: () => [...bindings.values()].map((b) => b.chain),
  }
}
