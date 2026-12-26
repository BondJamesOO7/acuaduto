
import type {
  TokenSecurityFinding,
  TokenSecuritySummary,
} from '../../src/shared/networkData.js'
import type {
  TokenSecurityAnalyzer,
  TokenSecurityNetwork,
  TokenSecurityRequest,
  TokenSecurityResponse,
  TokenSecurityResult,
} from './types.js'

const DEFAULT_TTL_MS = 10 * 60 * 1000
const DEFAULT_MAX_CACHE_ENTRIES = 2000
const DEFAULT_MAX_ASSETS = 10
const DEFAULT_MAX_CONCURRENT_INSPECTIONS = 3

export interface TokenSecurityServiceOptions {
  /** Returns the analyzer registered for the requested network. */
  analyzerFor: (
    network: TokenSecurityNetwork,
  ) => TokenSecurityAnalyzer | null

  now?: () => Date
  ttlMs?: number
  maxCacheEntries?: number
  maxAssets?: number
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
  maxAssets: number,
): void {
  if (
    typeof request.network !== 'string' ||
    request.network.trim().length === 0
  ) {
    throw new TypeError('A valid network is required')
  }

  if (!Array.isArray(request.assets)) {
    throw new TypeError('Assets must be an array')
  }

  if (request.assets.length === 0) {
    throw new TypeError('At least one asset is required')
  }

  if (request.assets.length > maxAssets) {
    throw new RangeError(`A maximum of ${maxAssets} assets is allowed`)
  }

  if (
    request.assets.some(
      (asset) => typeof asset !== 'string' || asset.trim().length === 0,
    )
  ) {
    throw new TypeError('Every asset identifier must be a non-empty string')
  }
}

function isTransientFailure(result: TokenSecurityResult): boolean {
  return result.security.findings.some(
    (item) =>
      item.code === 'inspection_rpc_unavailable' ||
      item.code === 'inspection_provider_unavailable',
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
  const maxAssets = Math.max(1, options.maxAssets ?? DEFAULT_MAX_ASSETS)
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

  function cacheKey(
    network: TokenSecurityNetwork,
    assetId: string,
  ): string {
    return `${network}:${assetId}`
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
    assetId: string,
    analyzer: TokenSecurityAnalyzer | null,
  ): Promise<TokenSecurityResult> {
    if (!analyzer) {
      return {
        assetId,
        security: makeSummary(
          'inconclusive',
          'inspection_analyzer_unavailable',
          'warning',
          'Security analysis unavailable',
          'No security analyzer is currently registered for this network. This asset has not been inspected and must not be considered safe.',
          now,
        ),
      }
    }

    const normalizedAssetId = analyzer.normalizeAssetId
      ? analyzer.normalizeAssetId(assetId)
      : assetId.trim()

    if (
      normalizedAssetId.length === 0 ||
      (analyzer.isValidAssetId &&
        !analyzer.isValidAssetId(normalizedAssetId))
    ) {
      return {
        assetId,
        security: makeSummary(
          'inconclusive',
          'invalid_asset_identifier',
          'warning',
          'Invalid asset identifier',
          'The supplied asset identifier is not valid for this network. No on-chain inspection was performed.',
          now,
        ),
      }
    }

    const key = cacheKey(network, normalizedAssetId)
    const cached = readCache(key)

    if (cached) return cached

    const existing = inFlight.get(key)
    if (existing) return existing

    const inspection = (async (): Promise<TokenSecurityResult> => {
      try {
        const security = await withInspectionSlot(() =>
          analyzer.inspect(network, normalizedAssetId, now),
        )

        return {
          assetId: normalizedAssetId,
          security,
        }
      } catch {
        return {
          assetId: normalizedAssetId,
          security: makeSummary(
            'inconclusive',
            'inspection_provider_unavailable',
            'warning',
            'On-chain inspection incomplete',
            'The network analyzer or a required data provider failed. The engine cannot draw a conclusion from incomplete data.',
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
      validateRequest(request, maxAssets)

      const analyzer = options.analyzerFor(request.network)

      const normalizedAssets = request.assets.map((asset) => {
        if (!analyzer?.normalizeAssetId) return asset.trim()
        return analyzer.normalizeAssetId(asset)
      })

      const uniqueAssets = [...new Set(normalizedAssets)]

      const results = await Promise.all(
        uniqueAssets.map((assetId) =>
          inspectOne(request.network, assetId, analyzer),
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
