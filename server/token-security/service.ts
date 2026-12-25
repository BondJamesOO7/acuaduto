
import type {
  TokenSecurityFinding,
  TokenSecuritySummary,
} from '../../src/shared/networkData.js'
import { inspectEvmToken } from './evm.js'
import type {
  TokenSecurityNetwork,
  TokenSecurityRequest,
  TokenSecurityResponse,
  TokenSecurityResult,
  TokenSecurityRpc,
} from './types.js'

const CHAIN_IDS: Record<TokenSecurityNetwork, number> = {
  base: 8453,
  ethereum: 1,
}

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/
const DEFAULT_TTL_MS = 10 * 60 * 1000
const DEFAULT_MAX_CACHE_ENTRIES = 2000
const DEFAULT_MAX_CONTRACTS = 10
const DEFAULT_MAX_CONCURRENT_INSPECTIONS = 3

export interface TokenSecurityServiceOptions {
  /** Supplies a read-only RPC client for the requested network. */
  rpcFor: (network: TokenSecurityNetwork) => TokenSecurityRpc
  now?: () => Date
  ttlMs?: number
  maxCacheEntries?: number
  maxContracts?: number
  maxConcurrentInspections?: number
}

export interface TokenSecurityService {
  inspect(request: TokenSecurityRequest): Promise<TokenSecurityResponse>
}

interface CacheEntry {
  result: TokenSecurityResult
  expiresAt: number
}

function makeSummary(
  status: TokenSecuritySummary['status'],
  code: string,
  severity: TokenSecurityFinding['severity'],
  title: string,
  detail: string,
  now: () => Date,
): TokenSecuritySummary {
  return {
    status,
    checkedAt: now().toISOString(),
    findings: [{ code, severity, title, detail }],
  }
}

function validateRequest(
  request: TokenSecurityRequest,
  maxContracts: number,
): void {
  if (request.network !== 'base' && request.network !== 'ethereum') {
    throw new TypeError('Unsupported token security network')
  }

  if (!Array.isArray(request.contracts)) {
    throw new TypeError('Contracts must be an array')
  }

  if (request.contracts.length === 0) {
    throw new TypeError('At least one contract is required')
  }

  if (request.contracts.length > maxContracts) {
    throw new RangeError(`A maximum of ${maxContracts} contracts is allowed`)
  }

  if (request.contracts.some((contract) => typeof contract !== 'string')) {
    throw new TypeError('Every contract must be a string')
  }
}

function isTransientFailure(result: TokenSecurityResult): boolean {
  return result.security.findings.some(
    (item) => item.code === 'inspection_rpc_unavailable',
  )
}

export function createTokenSecurityService(
  options: TokenSecurityServiceOptions,
): TokenSecurityService {
  const now = options.now ?? (() => new Date())
  const ttlMs = Math.max(0, options.ttlMs ?? DEFAULT_TTL_MS)
  const maxCacheEntries = Math.max(
    1,
    options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES,
  )
  const maxContracts = Math.max(
    1,
    options.maxContracts ?? DEFAULT_MAX_CONTRACTS,
  )
  const maxConcurrentInspections = Math.max(
    1,
    options.maxConcurrentInspections ?? DEFAULT_MAX_CONCURRENT_INSPECTIONS,
  )

  const cache = new Map<string, CacheEntry>()
  const inFlight = new Map<string, Promise<TokenSecurityResult>>()

  let activeInspections = 0
  const waitingInspections: Array<() => void> = []

  async function acquireSlot(): Promise<void> {
    if (activeInspections < maxConcurrentInspections) {
      activeInspections += 1
      return
    }

    await new Promise<void>((resolve) => {
      waitingInspections.push(resolve)
    })
  }

  function releaseSlot(): void {
    const next = waitingInspections.shift()

    if (next) {
      next()
      return
    }

    activeInspections -= 1
  }

  async function withInspectionSlot<T>(
    operation: () => Promise<T>,
  ): Promise<T> {
    await acquireSlot()

    try {
      return await operation()
    } finally {
      releaseSlot()
    }
  }

  function cacheKey(network: TokenSecurityNetwork, contract: string): string {
    return `${CHAIN_IDS[network]}:${contract.toLowerCase()}`
  }

  function readCache(key: string): TokenSecurityResult | null {
    const entry = cache.get(key)
    if (!entry) return null

    if (entry.expiresAt <= now().getTime()) {
      cache.delete(key)
      return null
    }

    cache.delete(key)
    cache.set(key, entry)

    return entry.result
  }

  function writeCache(key: string, result: TokenSecurityResult): void {
    if (ttlMs === 0 || isTransientFailure(result)) return

    cache.delete(key)
    cache.set(key, {
      result,
      expiresAt: now().getTime() + ttlMs,
    })

    while (cache.size > maxCacheEntries) {
      const oldestKey = cache.keys().next().value
      if (oldestKey === undefined) break
      cache.delete(oldestKey)
    }
  }

  async function inspectOne(
    network: TokenSecurityNetwork,
    contract: string,
  ): Promise<TokenSecurityResult> {
    const normalizedContract = contract.toLowerCase()

    if (!ADDRESS_PATTERN.test(contract)) {
      return {
        contract,
        security: makeSummary(
          'inconclusive',
          'invalid_contract_address',
          'warning',
          'Invalid contract address',
          'The supplied value is not a valid 20-byte EVM address. No on-chain inspection was performed.',
          now,
        ),
      }
    }

    const key = cacheKey(network, normalizedContract)
    const cached = readCache(key)
    if (cached) return cached

    const existing = inFlight.get(key)
    if (existing) return existing

    const inspection = (async (): Promise<TokenSecurityResult> => {
      try {
        const security = await withInspectionSlot(async () => {
          const rpc = options.rpcFor(network)

          return inspectEvmToken(
            rpc,
            network,
            normalizedContract,
            now,
          )
        })

        return {
          contract: normalizedContract,
          security,
        }
      } catch {
        return {
          contract: normalizedContract,
          security: makeSummary(
            'inconclusive',
            'inspection_rpc_unavailable',
            'warning',
            'On-chain inspection incomplete',
            'The RPC client could not be created or a required request failed. The engine cannot draw a conclusion from incomplete data.',
            now,
          ),
        }
      }
    })()

    inFlight.set(key, inspection)

    try {
      const result = await inspection
      writeCache(key, result)
      return result
    } finally {
      if (inFlight.get(key) === inspection) {
        inFlight.delete(key)
      }
    }
  }

  return {
    async inspect(request): Promise<TokenSecurityResponse> {
      validateRequest(request, maxContracts)

      const uniqueContracts = [
        ...new Set(request.contracts.map((contract) => contract.toLowerCase())),
      ]

      const results = await Promise.all(
        uniqueContracts.map((contract) =>
          inspectOne(request.network, contract),
        ),
      )

      return {
        network: request.network,
        results,
        generatedAt: now().toISOString(),
      }
    },
  }
}
