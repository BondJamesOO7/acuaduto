interface Req {
  method?: string
}
interface Res {
  status(code: number): Res
  setHeader(name: string, value: string): void
  json(body: unknown): void
}

/**
 * The AI assistant endpoint. GET tells the client whether an assistant is configured. POST would run it.
 * No provider is connected yet, so POST answers 501. When an engine is chosen and approved, it is wired here and reads its
 * key from process.env.AI_API_KEY. The key never leaves the server.
 */
export default function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store')
  // No engine is connected yet, so the assistant is never available. AI_PROVIDER is read here once one is added.
  if (req.method === 'POST') {
    res.status(501).json({ error: 'The assistant is not configured yet.' })
    return
  }
  res.status(200).json({ available: false })
}
