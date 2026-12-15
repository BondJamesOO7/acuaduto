// Minimal shapes of a Vercel function request and response, so no extra package is needed.
interface Res {
  status(code: number): Res
  setHeader(name: string, value: string): void
  json(body: unknown): void
}

/** GET /api/health: the deployment is up. It shows no configuration and no secret. */
export default function handler(_req: unknown, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  res.status(200).json({ ok: true, service: 'meridian', time: new Date().toISOString() })
}
