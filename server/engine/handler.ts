import { SUPPORTED_CHAIN, type ApiErrorBody, type ErrorCode } from '../../src/shared/wallet.js'
import { loadConfig, type EngineConfig } from './config.js'
import { createWalletEngine, type WalletEngine } from './engine.js'
import { EngineError, SAFE_MESSAGES, STATUS_BY_CODE } from './errors.js'
import { RateLimiter } from './limits.js'
import { createBlockscout } from './providers/blockscout.js'
import { createRpc } from './rpc.js'
import { parseWalletQuery, type QueryRules, type RawQuery, type WalletQuery } from './validate.js'

// Minimal shapes of a Vercel function request and response, so no extra package is needed.
export interface Req {
  method?: string
  query?: RawQuery
  headers?: Record<string, string | string[] | undefined>
}
export interface Res {
  status(code: number): Res
  setHeader(name: string, value: string): void
  json(body: unknown): void
}

export interface Runtime {
  engine: WalletEngine
  limiter: RateLimiter
}

/** Builds the real engine from the environment. Called once per warm instance, so the cache and the limiter persist between calls. */
export function createRuntime(config: EngineConfig = loadConfig(process.env), overrides: Partial<Runtime> = {}): Runtime {
  return {
    engine:
      overrides.engine ??
      createWalletEngine({
        rpc: createRpc({ url: config.rpcUrl, timeoutMs: config.providerTimeoutMs }),
        blockscout: config.blockscoutEnabled ? createBlockscout({ apiKey: config.blockscoutApiKey, timeoutMs: config.providerTimeoutMs }) : null,
      }),
    limiter: overrides.limiter ?? new RateLimiter(config.rateLimitPerMinute),
  }
}

let shared: Runtime | null = null
export function sharedRuntime(): Runtime {
  shared ??= createRuntime()
  return shared
}

function clientKey(req: Req): string {
  const raw = req.headers?.['x-forwarded-for']
  const first = (Array.isArray(raw) ? raw[0] : raw)?.split(',')[0]?.trim()
  return first && first.length <= 64 ? first : 'unknown'
}

function fail(res: Res, code: ErrorCode, extra?: Partial<ApiErrorBody['error']>, headers: Record<string, string> = {}): void {
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
  const body: ApiErrorBody = { error: { code, message: SAFE_MESSAGES[code], ...extra } }
  res.status(STATUS_BY_CODE[code]).json(body)
}

export interface EndpointSpec {
  rules?: QueryRules
  /** Runs the endpoint. Returns the JSON body and, optionally, a status (default 200). May throw an EngineError. */
  run(query: WalletQuery, engine: WalletEngine): Promise<{ body: unknown; status?: number; error?: ApiErrorBody['error'] }>
}

/**
 * Wraps an endpoint with everything every wallet endpoint shares: GET only, a per client rate limit, strict query
 * validation, safe error bodies (never a stack, a URL or provider text) and no-store headers. The chain is fixed to Base Sepolia.
 */
export function createWalletHandler(spec: EndpointSpec, getRuntime: () => Runtime = sharedRuntime) {
  return async function handler(req: Req, res: Res): Promise<void> {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Meridian-Chain', SUPPORTED_CHAIN.key)
    if (req.method !== 'GET') return fail(res, 'method_not_allowed', undefined, { Allow: 'GET' })
    try {
      const runtime = getRuntime()
      const limit = runtime.limiter.hit(clientKey(req))
      if (!limit.allowed) return fail(res, 'rate_limited', undefined, { 'Retry-After': String(limit.retryAfterSeconds) })
      const query = parseWalletQuery(req.query ?? {}, spec.rules)
      const result = await spec.run(query, runtime.engine)
      if (result.error) return void res.status(result.status ?? 502).json({ error: result.error, ...(isObject(result.body) ? result.body : {}) })
      res.status(result.status ?? 200).json(result.body)
    } catch (error) {
      if (error instanceof EngineError) return fail(res, error.code)
      // Only the kind of error is logged. Messages can carry URLs, and URLs can carry keys.
      console.error('wallet endpoint failed:', error instanceof Error ? error.name : 'unknown')
      fail(res, 'internal_error')
    }
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
