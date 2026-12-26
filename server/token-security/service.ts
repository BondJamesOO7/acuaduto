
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

interface PreparedAsset {
  originalId: string
  normalizedId: string
  error?: string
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

  function prepareAsset(
    assetId: string,
    analyzer: TokenSecurityAnalyzer,
  ): PreparedAsset {
    try {
      const normalizedId = analyzer.normalizeAssetId
        ? analyzer.normalizeAssetId(assetId.trim())
        : assetId.trim()

      if (
        !normalizedId ||
        (analyzer.isValidAssetId &&
          !analyzer.isValidAssetId(normalizedId))
      ) {
        return {
          originalId: assetId,
          normalizedId,
          error: 'invalid_asset_identifier',
        }
      }

      return {
        originalId: assetId,
        normalizedId,
      }
    } catch {
      return {
        originalId: assetId,
        normalizedId: assetId,
        error: 'invalid_asset_identifier',
      }
    }
  }

  async function inspectOne(
    network: TokenSecurityNetwork,
    asset: PreparedAsset,
    analyzer: TokenSecurityAnalyzer | null,
  ): Promise<TokenSecurityResult> {
    if (asset.error) {
      return {
        assetId: asset.originalId,
        security: makeSummary(
          'inconclusive',
          asset.error,
          'warning',
          'Invalid asset identifier',
          'The supplied asset identifier could not be validated for this network. No on-chain inspection was performed.',
          now,
        ),
      }
    }

    if (!analyzer) {
      return {
        assetId: asset.originalId,
        security: makeSummary(
          'inconclusive',
          'inspection_analyzer_unavailable',
          'warning',
          'Security analysis unavailable',
          'No security analyzer is registered for this network. This asset has not been inspected and must not be considered safe.',
          now,
        ),
      }
    }

    const key = cacheKey(network, asset.normalizedId)
    const cached = readCache(key)

    if (cached) return cached

    const existing = inFlight.get(key)
    if (existing) return existing

    const inspection = (async (): Promise<TokenSecurityResult> => {
      try {
        const security = await withInspectionSlot(() =>
          analyzer.inspect(network, asset.normalizedId, now),
        )

        return {
          assetId: asset.normalizedId,
          security,
        }
      } catch {
        return {
          assetId: asset.normalizedId,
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

      let analyzer: TokenSecurityAnalyzer | null

      try {
        analyzer = options.analyzerFor(request.network)
      } catch {
        analyzer = null
      }

      const preparedAssets: PreparedAsset[] = analyzer
        ? request.assets.map((asset) => prepareAsset(asset, analyzer))
        : request.assets.map((asset) => ({
            originalId: asset,
            normalizedId: asset.trim(),
          }))

      const uniqueAssets = new Map<string, PreparedAsset>()

      for (const asset of preparedAssets) {
        const key = asset.error
          ? `invalid:${asset.originalId}`
          : asset.normalizedId

        if (!uniqueAssets.has(key)) {
          uniqueAssets.set(key, asset)
        }
      }

      const results = await Promise.all(
        [...uniqueAssets.values()].map((asset) =>
          inspectOne(request.network, asset, analyzer),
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
