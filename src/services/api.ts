import { ENV } from '@/config/env'
import type { ErrorCode } from '@/shared/wallet'

/** A typed client for the serverless functions in api/. Every service goes through it. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The machine readable code of the API error contract, when the server sent one. */
    readonly code?: ErrorCode,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function errorOf(body: unknown): { message: string; code?: ErrorCode } | null {
  if (typeof body !== 'object' || body === null || !('error' in body)) return null
  const error = body.error
  if (typeof error === 'string') return { message: error }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const { message, code } = error as { message: unknown; code?: unknown }
    return { message: String(message), code: typeof code === 'string' ? (code as ErrorCode) : undefined }
  }
  return null
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${ENV.apiBaseUrl}/api/${path.replace(/^\//, '')}`, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } })
  } catch {
    throw new ApiError('The server could not be reached.', 0, 'provider_unavailable')
  }
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const e = errorOf(body)
    throw new ApiError(e?.message ?? `Request failed (${res.status})`, res.status, e?.code)
  }
  return body as T
}
