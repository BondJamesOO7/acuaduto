import type { IncomingMessage, ServerResponse } from 'node:http'
import { loadEnv, type Plugin } from 'vite'

type Handler = (req: unknown, res: unknown) => Promise<void> | void

/**
 * Serves the functions in api/ from the Vite dev server, so the whole app works locally with `bun run dev` and no
 * account or extra tool. It is for development only (apply: 'serve'): in production the host runs the same files.
 * Server variables from .env (for example BASE_SEPOLIA_RPC_URL) are loaded into process.env here, never into the browser bundle.
 */
export function devApi(): Plugin {
  return {
    name: 'meridian-dev-api',
    apply: 'serve',
    config(_config, { mode }) {
      for (const [key, value] of Object.entries(loadEnv(mode, process.cwd(), ''))) process.env[key] ??= value
    },
    configureServer(server) {
      const handle = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const name = url.pathname.startsWith('/api/') ? url.pathname.slice(5) : null
        if (!name || !/^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(name)) return next()
        const query: Record<string, string | string[]> = {}
        for (const [key, value] of url.searchParams) {
          const current = query[key]
          query[key] = current === undefined ? value : Array.isArray(current) ? [...current, value] : [current, value]
        }
        // Like the host, parse a JSON body before the function runs (small ones only).
        let body: unknown
        if (req.method === 'POST' && (req.headers['content-type'] ?? '').toString().toLowerCase().startsWith('application/json')) {
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of req) {
            size += (chunk as Buffer).length
            if (size > 100_000) break
            chunks.push(chunk as Buffer)
          }
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
          } catch {
            body = undefined
          }
        }
        const wrapped = {
          method: req.method,
          query,
          headers: req.headers,
          body,
          status(code: number) {
            res.statusCode = code
            return wrapped.res
          },
          res: undefined as unknown,
        }
        const out = {
          status(code: number) {
            res.statusCode = code
            return out
          },
          setHeader: (key: string, value: string) => res.setHeader(key, value),
          json(body: unknown) {
            res.setHeader('content-type', 'application/json')
            res.end(JSON.stringify(body))
          },
        }
        wrapped.res = out
        try {
          const mod: unknown = await server.ssrLoadModule(`/api/${name}.ts`)
          const handler = typeof mod === 'object' && mod !== null && 'default' in mod ? (mod.default as Handler) : null
          if (typeof handler !== 'function') return next()
          await handler(wrapped, out)
        } catch (error) {
          res.statusCode = 500
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify({ error: { code: 'internal_error', message: error instanceof Error ? error.name : 'error' } }))
        }
      }
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next) => void handle(req, res, next))
    },
  }
}
