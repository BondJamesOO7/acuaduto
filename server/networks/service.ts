import { EngineError } from '../engine/errors.js'
import { hasCapability, type NetworkDef } from '../../src/shared/networks.js'
import type { NativeAmount, NetworkSectionName, NetworkSectionResponse, NSection } from '../../src/shared/networkData.js'
import type { ReaderDeps } from './common.js'
import { createCardanoReader } from './cardano.js'
import { createEvmReader } from './evm.js'
import { createNearReader } from './near.js'
import { createTonReader } from './ton.js'
import { createTronReader } from './tron.js'
import { createSolanaReader } from './solana.js'
import { createSuiReader } from './sui.js'
import type { NetworkReader } from './types.js'

export function createReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  switch (net.family) {
    case 'evm':
      return createEvmReader(net, deps)
    case 'solana':
      return createSolanaReader(net, deps)
    case 'sui':
      return createSuiReader(net, deps)
    case 'cardano':
      return createCardanoReader(net, deps)
    case 'ton':
      return createTonReader(net, deps)
    case 'tron':
      return createTronReader(net, deps)
    case 'near':
      return createNearReader(net, deps)
  }
}

export interface NetworkServiceOptions {
  readerFor?: (net: NetworkDef) => NetworkReader
  deps?: ReaderDeps
  now?: () => number
  /** How long a successful reading is reused (default 30 s). Failures are never kept. */
  ttlMs?: number
}

interface Entry {
  at: number
  value: NSection<unknown>
}

/**
 * Reads one section (balance, tokens or activity) of one account on one network. Sections are independent: one that fails does
 * not stop the others, and a failure is an error section, never an empty one. The cache key holds the network scope and the
 * address, so two networks (or two addresses) never share a reading. A capability the network does not offer is answered
 * "unsupported" without calling anything.
 */
export function createNetworkService(options: NetworkServiceOptions = {}) {
  const now = options.now ?? Date.now
  const ttl = options.ttlMs ?? 30_000
  const readers = new Map<string, NetworkReader>()
  const cache = new Map<string, Entry>()
  const inflight = new Map<string, Promise<NSection<unknown>>>()
  const deps: ReaderDeps = options.deps ?? { timeoutMs: 9000 }
  const readerOf = (net: NetworkDef): NetworkReader => {
    let r = readers.get(net.key)
    if (!r) {
      r = (options.readerFor ?? ((n) => createReader(n, deps)))(net)
      readers.set(net.key, r)
    }
    return r
  }

  async function run(net: NetworkDef, address: string, section: NetworkSectionName, cursor: string | null): Promise<NSection<unknown>> {
    const cap = net.capabilities[section]
    if (!hasCapability(net, section)) return { status: 'unsupported', reason: cap.note ?? 'This network does not offer it.' }
    const reader = readerOf(net)
    try {
      if (section === 'balance') return { status: 'ok', data: await reader.balance(address) }
      if (section === 'tokens') return reader.tokens ? { status: 'ok', data: await reader.tokens(address, cursor) } : { status: 'unsupported', reason: cap.note ?? 'This network does not offer it.' }
      return reader.activity ? { status: 'ok', data: await reader.activity(address, cursor) } : { status: 'unsupported', reason: cap.note ?? 'This network does not offer it.' }
    } catch (error) {
      if (error instanceof EngineError) return { status: 'error', error: { code: error.code } }
      return { status: 'error', error: { code: 'provider_unavailable' } }
    }
  }

  return {
    async read(net: NetworkDef, address: string, section: NetworkSectionName, cursor: string | null, refresh = false): Promise<NetworkSectionResponse<unknown>> {
      const key = `${net.scope}|${net.family === 'evm' ? address.toLowerCase() : address}|${section}|${cursor ?? ''}`
      const hit = cache.get(key)
      const fresh = hit && now() - hit.at < ttl
      // An explicit refresh skips the reuse, but not within a few seconds of the last reading (it protects the source).
      const useCache = fresh && (!refresh || now() - hit.at < 5000)
      let result: NSection<unknown>
      if (useCache && hit) result = hit.value
      else {
        let task = inflight.get(key)
        if (!task) {
          task = run(net, address, section, cursor).finally(() => inflight.delete(key))
          inflight.set(key, task)
        }
        result = await task
        if (result.status === 'ok') {
          cache.set(key, { at: now(), value: result })
          if (cache.size > 500) cache.delete(cache.keys().next().value as string)
        }
      }
      return { network: { key: net.key, scope: net.scope, family: net.family }, address, section, generatedAt: new Date(now()).toISOString(), result }
    },
  }
}

export type NetworkService = ReturnType<typeof createNetworkService>
export type { NativeAmount }
