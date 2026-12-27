
import { RateLimiter } from '../engine/limits.js'
import { loadApiConfig } from '../intelligence-api/config.js'
import { ApiFailure } from '../intelligence-api/errors.js'
import { createIntelligenceHandler } from '../intelligence-api/handler.js'
import { checkNames, type RawQuery } from '../intelligence-api/parse.js'
import { NETWORKS, networkByKey, parseNetworkAddress, type NetworkDef } from '../../src/shared/networks.js'
import type { ReaderSection } from '../../src/shared/networkData.js'
import { createPositionsService, type PositionsService } from '../portfolio/positions.js'
import { createPriceService, type PriceService } from '../portfolio/prices.js'
import { createNftService, type NftService } from './nfts.js'
import { createNetworkStatsService, type NetworkStatsService } from '../networkStats/service.js'
import type { StatsSection } from '../../src/shared/networkStats.js'
import { createNetworkService, type NetworkService } from './service.js'

export interface NetworkRuntime {
  service: NetworkService
  stats: NetworkStatsService
  prices: PriceService
  positions: PositionsService
  nfts: NftService
  limiters: { read: RateLimiter; ask: RateLimiter }
}

export function createNetworkRuntime(env: Record<string, string | undefined> = process.env, service?: NetworkService, stats: NetworkStatsService = createNetworkStatsService(), prices: PriceService = createPriceService(), positions: PositionsService = createPositionsService(), nfts: NftService = createNftService()): NetworkRuntime {
  const config = loadApiConfig(env)

  const baseAlchemyKey = env.BASE_ALCHEMY_API_KEY?.trim()
  const ethereumAlchemyKey = env.ETHEREUM_ALCHEMY_API_KEY?.trim()
  const bnbAlchemyKey = env.BNB_ALCHEMY_API_KEY?.trim()

  const runtimeService = service ?? createNetworkService({
    deps: {
      timeoutMs: 9000,
      alchemyApiKeys: {
        ...(baseAlchemyKey ? { base: baseAlchemyKey } : {}),
        ...(ethereumAlchemyKey ? { ethereum: ethereumAlchemyKey } : {}),
        ...(bnbAlchemyKey ? { bnb: bnbAlchemyKey } : {}),
      },
    },
  })

  // A portfolio of several addresses reads many sections at once, so this endpoint allows more than the wallet one. The sources are protected by the caches and the limits per source, not by this number.
  const set = Number.parseInt(env.NETWORK_RATE_LIMIT_PER_MINUTE ?? '', 10)
  const perMinute = Number.isInteger(set) && set > 0 ? Math.min(1200, set) : Math.max(config.readPerMinute, 240)
  return { service: runtimeService, stats, prices, positions, nfts, limiters: { read: new RateLimiter(perMinute), ask: new RateLimiter(config.askPerMinute) } }
}

let shared: NetworkRuntime | null = null
export const sharedNetworkRuntime = (): NetworkRuntime => (shared ??= createNetworkRuntime())

const SECTIONS: readonly ReaderSection[] = ['balance', 'tokens', 'activity']
const POSITIONS = 'positions'

function one(query: RawQuery, name: string): string | undefined {
  const v = query[name]
  if (Array.isArray(v)) throw new ApiFailure('invalid_parameter')
  return v
}

export interface ParsedRead {
  net: NetworkDef
  address: string
  section: ReaderSection
  cursor: string | null
  refresh: boolean
}

/** Validates a read: the network by its key, the address by the network's OWN family, the section and the cursor. */
export type ParsedStats = { net: NetworkDef; section: StatsSection }

/**
 * Validates a network-wide read. It takes a network and a section and nothing else: an address (or a cursor) is refused, so a
 * wallet can never shape a network metric. Base Sepolia is allowed here: its network figures come from public sources, not from the wallet engine.
 */
export function parseStats(query: RawQuery): ParsedStats {
  checkNames(query, ['network', 'section'])
  const net = networkByKey(one(query, 'network'))
  if (!net || (net.state !== 'active' && net.state !== 'limited')) throw new ApiFailure('unsupported_chain')
  const section = one(query, 'section')
  if (section !== 'network' && section !== 'apps') throw new ApiFailure('invalid_parameter')
  return { net, section }
}

/** Prices are about named assets of one network, never about an address: the answer takes a network and a list of asset ids. */
export function parsePrices(query: RawQuery): { net: NetworkDef; ids: string[] } {
  checkNames(query, ['network', 'section', 'ids'])
  const net = networkByKey(one(query, 'network'))
  if (!net || (net.state !== 'active' && net.state !== 'limited')) throw new ApiFailure('unsupported_chain')
  const raw = one(query, 'ids')
  const ids = raw ? raw.split(',') : []
  if (ids.length === 0 || ids.length > 40 || ids.some((i) => !/^[A-Za-z0-9:_.<>-]{1,200}$/.test(i)) || new Set(ids).size !== ids.length) throw new ApiFailure('invalid_parameter')
  return { net, ids }
}

export function parseRead(query: RawQuery): ParsedRead {
  checkNames(query, ['network', 'address', 'section', 'cursor', 'refresh'])
  const net = networkByKey(one(query, 'network'))
  // Base Sepolia is read by the wallet engine, not by this one. Planned or unavailable networks are not read at all.
  if (!net || net.key === 'base-sepolia' || (net.state !== 'active' && net.state !== 'limited')) throw new ApiFailure('unsupported_chain')
  const address = parseNetworkAddress(net, one(query, 'address'))
  if (!address) throw new ApiFailure('invalid_address')
  const section = one(query, 'section') as ReaderSection | undefined
  if (!section || !SECTIONS.includes(section)) throw new ApiFailure('invalid_parameter')
  const cursor = one(query, 'cursor') ?? null
  if (cursor !== null && (section === 'balance' || !/^[A-Za-z0-9_-]{1,600}$/.test(cursor))) throw new ApiFailure('invalid_parameter')
  const refresh = one(query, 'refresh')
  if (refresh !== undefined && !['1', 'true', '0', 'false'].includes(refresh)) throw new ApiFailure('invalid_parameter')
  return { net, address, section, cursor, refresh: refresh === '1' || refresh === 'true' }
}

export function networkEndpoint(get: () => NetworkRuntime = sharedNetworkRuntime) {
  return createIntelligenceHandler(
    {
      method: 'GET',
      limiter: 'read',
      run: async ({ query }) => {
        // "network" and "apps" are about the whole chain and take no address. The other sections are about one address.
        const kind = one(query, 'section')
        if (kind === 'network' || kind === 'apps') {
          const s = parseStats(query)
          return get().stats.read(s.net, s.section)
        }
        if (kind === 'prices') {
          const p = parsePrices(query)
          return get().prices.read(p.net, p.ids)
        }
        if (kind === POSITIONS) {
          checkNames(query, ['network', 'address', 'section'])
          const net = networkByKey(one(query, 'network'))
          if (!net || (net.state !== 'active' && net.state !== 'limited')) throw new ApiFailure('unsupported_chain')
          const address = parseNetworkAddress(net, one(query, 'address'))
          if (!address) throw new ApiFailure('invalid_address')
          return get().positions.read(net, address)
        }
        if (kind === 'nfts') {
          checkNames(query, ['network', 'address', 'section', 'cursor'])
          const net = networkByKey(one(query, 'network'))
          if (!net || (net.state !== 'active' && net.state !== 'limited')) throw new ApiFailure('unsupported_chain')
          const address = parseNetworkAddress(net, one(query, 'address'))
          if (!address) throw new ApiFailure('invalid_address')
          const cursor = one(query, 'cursor') ?? null
          if (cursor !== null && !/^[A-Za-z0-9_-]{1,600}$/.test(cursor)) throw new ApiFailure('invalid_parameter')
          return get().nfts.read(net, address, cursor)
        }
        const p = parseRead(query)
        return get().service.read(p.net, p.address, p.section, p.cursor, p.refresh)
      },
    },
    () => get(),
  )
}

export const KNOWN_NETWORKS = NETWORKS.map((n) => n.key)
