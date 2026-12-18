/**
 * FIXTURES for the network reader tests: a fake `fetch` that answers with provider-shaped JSON written by hand. These prove how
 * answers are READ (identities, amounts, paging, failures). They are not proof that a network works: that is what
 * scripts/verify-networks.ts does with real, read-only calls.
 */
export interface Call {
  url: URL
  body: unknown
}

export interface Route {
  match: (url: URL, body: unknown) => boolean
  // eslint-disable-next-line
  reply: unknown
  status?: number
  headers?: Record<string, string>
}

export function fakeFetch(routes: Route[]): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = ((input: URL | string, init?: RequestInit) => {
    const url = input instanceof URL ? input : new URL(String(input))
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
    calls.push({ url, body })
    const route = routes.find((r) => r.match(url, body))
    if (!route) return Promise.resolve(new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } }))
    const payload = typeof route.reply === 'function' ? (route.reply as (u: URL, b: unknown) => unknown)(url, body) : route.reply
    return Promise.resolve(new Response(JSON.stringify(payload), { status: route.status ?? 200, headers: { 'content-type': 'application/json', ...route.headers } }))
  }) as typeof fetch
  return { fetchImpl, calls }
}

export const rpcResult = (result: unknown) => ({ jsonrpc: '2.0', id: 1, result })
export const method = (name: string) => (_u: URL, body: unknown) => typeof body === 'object' && body !== null && (body as { method?: string }).method === name
export const NO_WAIT = { sleep: () => Promise.resolve(), baseDelayMs: 0, maxDelayMs: 0 }
