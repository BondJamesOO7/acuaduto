import type { ApiErrorCode } from '../../src/shared/intelligence/product/types.js'

export const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  invalid_address: 400,
  unsupported_chain: 400,
  invalid_parameter: 400,
  method_not_allowed: 405,
  unsupported_media_type: 415,
  payload_too_large: 413,
  rate_limited: 429,
  not_found: 404,
  stale_cursor: 409,
  sources_unavailable: 502,
  knowledge_unavailable: 502,
  internal_error: 500,
}

/** Texts that are safe to show. They never carry a URL, a provider message, a stack or a prompt. */
export const SAFE_MESSAGES: Record<ApiErrorCode, string> = {
  invalid_address: 'The wallet address is not valid.',
  unsupported_chain: 'Only Base Sepolia is supported.',
  invalid_parameter: 'A parameter is missing, repeated, unknown or not valid.',
  method_not_allowed: 'This method is not allowed on this endpoint.',
  unsupported_media_type: 'The request body must be JSON.',
  payload_too_large: 'The request body is too large.',
  rate_limited: 'Too many requests. Try again in a moment.',
  not_found: 'Nothing was found for that request.',
  stale_cursor: 'The analysis changed since this page was made. Start again from the first page.',
  sources_unavailable: 'The data sources could not be read and nothing older is held for this wallet.',
  knowledge_unavailable: 'The analysis is not available right now.',
  internal_error: 'Something went wrong on the server.',
}

export class ApiFailure extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code)
    this.name = 'ApiFailure'
  }
}
