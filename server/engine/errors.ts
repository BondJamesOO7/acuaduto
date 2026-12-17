import type { ErrorCode, SectionError } from '../../src/shared/wallet.js'

/** What a person may read about each error. Provider text, URLs and stack traces never go into these messages. */
export const SAFE_MESSAGES: Record<ErrorCode, string> = {
  invalid_address: 'The wallet address is not valid.',
  unsupported_chain: 'Only Base Sepolia is supported.',
  invalid_parameter: 'A request parameter is not valid.',
  method_not_allowed: 'This endpoint only accepts GET requests.',
  rate_limited: 'Too many requests. Try again in a minute.',
  provider_timeout: 'The data provider took too long to answer.',
  provider_rate_limited: 'The data provider is limiting requests. Try again in a minute.',
  provider_blocked: 'The data provider refused the request.',
  provider_unavailable: 'The data provider is not available right now.',
  provider_bad_response: 'The data provider sent a response that could not be read.',
  provider_disabled: 'This data source is turned off on this server.',
  internal_error: 'Something went wrong on the server.',
}

export const STATUS_BY_CODE: Record<ErrorCode, number> = {
  invalid_address: 400,
  unsupported_chain: 400,
  invalid_parameter: 400,
  method_not_allowed: 405,
  rate_limited: 429,
  provider_timeout: 504,
  provider_rate_limited: 503,
  provider_blocked: 502,
  provider_unavailable: 502,
  provider_bad_response: 502,
  provider_disabled: 503,
  internal_error: 500,
}

/** An error with a code from the contract. The provider layer and the validators throw it. */
export class EngineError extends Error {
  constructor(
    readonly code: ErrorCode,
    /** The HTTP status the source answered with, when there was one. */
    readonly detail?: number,
    /** How long the source asked us to wait (Retry-After), in milliseconds, when it said. */
    readonly retryAfterMs?: number,
  ) {
    super(SAFE_MESSAGES[code])
    this.name = 'EngineError'
  }
}

export function toSectionError(error: unknown): SectionError {
  const code: ErrorCode = error instanceof EngineError ? error.code : 'internal_error'
  return { code, message: SAFE_MESSAGES[code] }
}
