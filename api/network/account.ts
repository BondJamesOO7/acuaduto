import { RateLimiter } from '../../server/engine/limits.js'
import { ApiFailure } from '../../server/intelligence-api/errors.js'
import {
  createIntelligenceHandler,
  type ApiReq,
  type ApiRes,
} from '../../server/intelligence-api/handler.js'
import { networkEndpoint } from '../../server/networks/endpoint.js'
import { createTokenSecurityRuntime } from '../../server/token-security/runtime.js'
import type {
  TokenSecurityNetwork,
  TokenSecurityRequest,
} from '../../server/token-security/types.js'

const walletHandler = networkEndpoint()

const tokenSecurityRuntime = createTokenSecurityRuntime()

// This limiter is independent of the wallet and portfolio read limiters.
const tokenSecurityLimiter = new RateLimiter(30)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseTokenSecurityRequest(body: unknown): TokenSecurityRequest {
  if (!isRecord(body)) {
    throw new ApiFailure('invalid_parameter')
  }

  const keys = Object.keys(body)
  if (keys.some((key) => key !== 'network' && key !== 'contracts')) {
    throw new ApiFailure('invalid_parameter')
  }

  const network = body.network
  if (network !== 'base' && network !== 'ethereum') {
    throw new ApiFailure('unsupported_chain')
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
    throw new ApiFailure('invalid_parameter')
  }

  return {
    network: network as TokenSecurityNetwork,
    contracts: contracts as string[],
  }
}

const tokenSecurityHandler = createIntelligenceHandler(
  {
    method: 'POST',
    limiter: 'read',
    run: async ({ body }) => {
      const request = parseTokenSecurityRequest(body)
      return tokenSecurityRuntime.service.inspect(request)
    },
  },
  () => ({
    limiters: {
      read: tokenSecurityLimiter,
      ask: tokenSecurityLimiter,
    },
  }),
)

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
