import { EngineError } from './errors.js'

export interface FetchJsonOptions {
  /** Only these host names may be called. The list is fixed in the code, never taken from a request. */
  allowedHosts: readonly string[]
  timeoutMs: number
  maxBytes?: number
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
  /** A JSON body makes it a POST (JSON-RPC and GraphQL). The body is built by the server, never copied from a request. */
  body?: unknown
}

/**
 * The only way the server calls an outside provider. It refuses anything that is not https to an allowed host (so a
 * request can never make the server call an arbitrary address), refuses redirects, enforces a timeout and a size cap,
 * and turns every failure into an EngineError whose message is safe to show. The URL is never put in an error.
 */
export async function fetchJson(url: URL, options: FetchJsonOptions): Promise<unknown> {
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !options.allowedHosts.includes(url.hostname)) {
    throw new EngineError('provider_unavailable')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)
  try {
    const res = await (options.fetchImpl ?? fetch)(url, {
      method: options.body === undefined ? 'GET' : 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: { accept: 'application/json', ...(options.body === undefined ? {} : { 'content-type': 'application/json' }), ...options.headers },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    })
    if (!res.ok) throw statusError(res.status, res.headers.get('retry-after'))
    if (!(res.headers.get('content-type') ?? '').toLowerCase().includes('json')) throw new EngineError('provider_bad_response')
    const text = await readLimited(res, options.maxBytes ?? 1_500_000)
    try {
      return JSON.parse(text) as unknown
    } catch {
      throw new EngineError('provider_bad_response')
    }
  } catch (error) {
    if (error instanceof EngineError) throw error
    if (error instanceof Error && error.name === 'AbortError') throw new EngineError('provider_timeout')
    throw new EngineError('provider_unavailable')
  } finally {
    clearTimeout(timer)
  }
}

function statusError(status: number, retryAfter: string | null = null): EngineError {
  if (status === 429) {
    const seconds = retryAfter && /^\d{1,4}$/.test(retryAfter.trim()) ? Number(retryAfter) : NaN
    return new EngineError('provider_rate_limited', status, Number.isFinite(seconds) ? seconds * 1000 : undefined)
  }
  if (status === 401 || status === 402 || status === 403) return new EngineError('provider_blocked', status)
  if (status === 408 || status === 504) return new EngineError('provider_timeout', status)
  if (status >= 500) return new EngineError('provider_unavailable', status)
  return new EngineError('provider_bad_response', status)
}

async function readLimited(res: Response, maxBytes: number): Promise<string> {
  const length = Number(res.headers.get('content-length'))
  if (Number.isFinite(length) && length > maxBytes) throw new EngineError('provider_bad_response')
  if (!res.body) return await res.text()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      throw new EngineError('provider_bad_response')
    }
    chunks.push(value)
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(merged)
}
