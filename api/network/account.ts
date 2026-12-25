
import { RateLimiter } from '../../server/engine/limits.js'
import { networkEndpoint } from '../../server/networks/endpoint.js'
import { createTokenSecurityRuntime } from '../../server/token-security/runtime.js'
import type {
  TokenSecurityNetwork,
  TokenSecurityRequest,
} from '../../server/token-security/types.js'

interface ApiReq {
  method?: string
  query?: Record<string, string | string[] | undefined>
  headers?: Record<string, string | string[] | undefined>
  body?: unknown
}

interface ApiRes {
  status(code: number): ApiRes
  setHeader(name: string, value: string): void
  json(body: unknown): void
}

type TokenSecurityErrorCode =
  | 'invalid_parameter'
  | 'unsupported_chain'
  | 'method_not_allowed'
  | 'unsupported_media_type'
  | 'payload_too_large'
  | 'rate_limited'
  | 'internal_error'

const ERROR_STATUS: Record<TokenSecurityErrorCode, number> = {
  invalid_parameter: 400,
  unsupported_chain: 400,
  method_not_allowed: 405,
  unsupported_media_type: 415,
  payload_too_large: 413,
  rate_limited: 429,
  internal_error: 500,
}

const SAFE_MESSAGES: Record<TokenSecurityErrorCode, string> = {
  invalid_parameter: 'A parameter is missing, repeated, unknown or not valid.',
  unsupported_chain: 'Only Base and Ethereum mainnet are supported.',
  method_not_allowed: 'This method is not allowed on this endpoint.',
  unsupported_media_type: 'The request body must be JSON.',
  payload_too_large: 'The request body is too large.',
  rate_limited: 'Too many requests. Try again in a moment.',
  internal_error: 'Something went wrong on the server.',
}

class TokenSecurityFailure extends Error {
  constructor(readonly code: TokenSecurityErrorCode) {
    super(code)
    this.name = 'TokenSecurityFailure'
  }
}

const walletHandler = networkEndpoint()

const tokenSecurityRuntime = createTokenSecurityRuntime()

// This limiter is independent of the wallet and portfolio read limiters.
const tokenSecurityLimiter = new RateLimiter(30)

const MAX_BODY_CHARS = 6000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function header(req: ApiReq, name: string): string | undefined {
  const value = req.headers?.[name]
  return Array.isArray(value) ? value[0] : value
}

function clientKey(req: ApiReq): string {
  const first = header(req, 'x-forwarded-for')?.split(',')[0]?.trim()
  return first && first.length <= 64 ? first : 'unknown'
}

function fail(
  res: ApiRes,
  code: TokenSecurityErrorCode,
  headers: Record<string, string> = {},
): void {
  for (const [name, value] of Object.entries(headers)) {
    res.setHeader(name, value)
  }

  res.status(ERROR_STATUS[code]).json({
    error: {
      code,
      message: SAFE_MESSAGES[code],
    },
  })
}

function parseTokenSecurityRequest(body: unknown): TokenSecurityRequest {
  if (!isRecord(body)) {
    throw new TokenSecurityFailure('invalid_parameter')
  }

  const keys = Object.keys(body)

  if (keys.some((key) => key !== 'network' && key !== 'contracts')) {
    throw new TokenSecurityFailure('invalid_parameter')
  }

  const network = body.network

  if (network !== 'base' && network !== 'ethereum') {
    throw new TokenSecurityFailure('unsupported_chain')
  }

  const contracts = body.contracts

  if (
    !Array.isArray(contracts) ||
    contracts.length === 0 ||
    contracts.length > 10 ||
    contracts.some(
      (contract) =>
        typeof contract !== 'string' ||
        !/^0x[a-fA-F0-9]{40}$/.test(contract),
    )
  ) {
    throw new TokenSecurityFailure('invalid_parameter')
  }

  return {
    network: network as TokenSecurityNetwork,
    contracts: contracts as string[],
  }
}

async function tokenSecurityHandler(
  req: ApiReq,
  res: ApiRes,
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')

  if (req.method !== 'POST') {
    return fail(res, 'method_not_allowed', { Allow: 'POST' })
  }

  try {
    const limit = tokenSecurityLimiter.hit(clientKey(req))

    if (!limit.allowed) {
      return fail(res, 'rate_limited', {
        'Retry-After': String(limit.retryAfterSeconds),
      })
    }

    if (
      !(header(req, 'content-type') ?? '')
        .toLowerCase()
        .startsWith('application/json')
    ) {
      return fail(res, 'unsupported_media_type')
    }

    const length = Number(header(req, 'content-length'))
    const bodyLength = JSON.stringify(req.body ?? null).length

    if (
      (Number.isFinite(length) && length > MAX_BODY_CHARS) ||
      bodyLength > MAX_BODY_CHARS
    ) {
      return fail(res, 'payload_too_large')
    }

    const request = parseTokenSecurityRequest(req.body)
    const result = await tokenSecurityRuntime.service.inspect(request)

    res.status(200).json(result)
  } catch (error) {
    if (error instanceof TokenSecurityFailure) {
      return fail(res, error.code)
    }

    console.error(
      'token security endpoint failed:',
      error instanceof Error ? error.name : 'unknown',
    )

    fail(res, 'internal_error')
  }
}

export default async function handler(
  req: ApiReq,
  res: ApiRes,
): Promise<void> {
  const route = req.query?.__route

  if (route === 'token-security') {
    return tokenSecurityHandler(req, res)
  }

  return walletHandler(req, res)
}
