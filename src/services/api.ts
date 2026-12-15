import { ENV } from '@/config/env'

/** A small typed client for the serverless functions in api/. Every service goes through it. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${ENV.apiBaseUrl}/api/${path.replace(/^\//, '')}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  })
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const message = typeof body === 'object' && body !== null && 'error' in body ? String((body).error) : `Request failed (${res.status})`
    throw new ApiError(message, res.status)
  }
  return body as T
}
