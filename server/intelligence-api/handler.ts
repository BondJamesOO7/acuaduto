import { ApiFailure, SAFE_MESSAGES, STATUS_BY_CODE } from './errors.js'
import type { ApiErrorBody, ApiErrorCode } from '../../src/shared/intelligence/product/types.js'
import { EngineError } from '../engine/errors.js'
import type { RateLimiter } from '../engine/limits.js'

export interface ApiReq {
  method?: string
  query?: Record<string, string | string[] | undefined>
  headers?: Record<string, string | string[] | undefined>
  body?: unknown
}
export interface ApiRes {
  status(code: number): ApiRes
  setHeader(name: string, value: string): void
  json(body: unknown): void
}

export interface EndpointContext {
  query: NonNullable<ApiReq['query']>
  body: unknown
  authorization: string | undefined
}

export interface Endpoint {
  method: 'GET' | 'POST'
  /** Which limiter counts this endpoint. Asking is limited harder than reading. */
  limiter: 'read' | 'ask'
  run(context: EndpointContext): Promise<unknown>
}

export interface HandlerDeps {
  limiters: { read: RateLimiter; ask: RateLimiter }
}

const MAX_BODY_CHARS = 6000

function header(req: ApiReq, name: string): string | undefined {
  const v = req.headers?.[name]
  return Array.isArray(v) ? v[0] : v
}

function clientKey(req: ApiReq): string {
  const first = header(req, 'x-forwarded-for')?.split(',')[0]?.trim()
  return first && first.length <= 64 ? first : 'unknown'
}

function fail(res: ApiRes, code: ApiErrorCode, headers: Record<string, string> = {}): void {
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v)
  const body: ApiErrorBody = { error: { code, message: SAFE_MESSAGES[code] } }
  res.status(STATUS_BY_CODE[code]).json(body)
}

/**
 * What every endpoint of the Intelligence API shares: one method per endpoint, a client rate limit, a JSON only body with a size
 * cap, strict validation by the endpoint, uniform error bodies that never carry a stack, a URL or provider text, and no-store
 * headers (the data belongs to one wallet and is never cached by a shared cache).
 */
export function createIntelligenceHandler(endpoint: Endpoint, getDeps: () => HandlerDeps) {
  return async function handler(req: ApiReq, res: ApiRes): Promise<void> {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.method !== endpoint.method) return fail(res, 'method_not_allowed', { Allow: endpoint.method })
    try {
      const limit = getDeps().limiters[endpoint.limiter].hit(clientKey(req))
      if (!limit.allowed) return fail(res, 'rate_limited', { 'Retry-After': String(limit.retryAfterSeconds) })
      if (endpoint.method === 'POST') {
        if (!(header(req, 'content-type') ?? '').toLowerCase().startsWith('application/json')) return fail(res, 'unsupported_media_type')
        const length = Number(header(req, 'content-length'))
        if ((Number.isFinite(length) && length > MAX_BODY_CHARS) || JSON.stringify(req.body ?? null).length > MAX_BODY_CHARS) return fail(res, 'payload_too_large')
      }
      const body = await endpoint.run({ query: req.query ?? {}, body: req.body, authorization: header(req, 'authorization') })
      res.status(200).json(body)
    } catch (error) {
      if (error instanceof ApiFailure) return fail(res, error.code)
      if (error instanceof EngineError) return fail(res, error.code === 'invalid_address' ? 'invalid_address' : error.code === 'unsupported_chain' ? 'unsupported_chain' : 'invalid_parameter')
      // Only the kind of error is logged. Messages can carry URLs, and URLs can carry keys.
      console.error('intelligence endpoint failed:', error instanceof Error ? error.name : 'unknown')
      fail(res, 'internal_error')
    }
  }
}
