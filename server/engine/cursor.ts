import { EngineError } from './errors.js'
import { isRecord } from './normalize/guards.js'

/**
 * A cursor is the "next page" parameters of the indexer, wrapped in base64url so the client can hand them back. The client
 * could edit it, so it is validated on the way in: only short plain keys and values are accepted, and the parameters are
 * only ever appended to a URL the server builds itself. A cursor can never change the host or the path.
 */
export type CursorParams = Record<string, string | number>

const KEY = /^[a-z_]{1,32}$/
const VALUE = /^[A-Za-z0-9_.:+-]{1,120}$/

export function sanitizeParams(value: unknown): CursorParams | null {
  if (!isRecord(value)) return null
  const entries = Object.entries(value)
  if (entries.length === 0 || entries.length > 10) return null
  const out: CursorParams = {}
  for (const [k, v] of entries) {
    if (!KEY.test(k)) return null
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
    else if (typeof v === 'string' && VALUE.test(v)) out[k] = v
    else return null
  }
  return out
}

export function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

export function decodeCursor(text: string): unknown {
  if (text.length > 1200 || !/^[A-Za-z0-9_-]+$/.test(text)) throw new EngineError('invalid_parameter')
  try {
    return JSON.parse(Buffer.from(text, 'base64url').toString('utf8')) as unknown
  } catch {
    throw new EngineError('invalid_parameter')
  }
}

/** A tokens cursor: one parameter set. */
export function decodeTokensCursor(text: string): CursorParams {
  const params = sanitizeParams(decodeCursor(text))
  if (!params) throw new EngineError('invalid_parameter')
  return params
}

/** An activity cursor: the next page of the transactions list and of the token transfers list (either can be null). */
export function decodeActivityCursor(text: string): { t: CursorParams | null; r: CursorParams | null } {
  const raw = decodeCursor(text)
  if (!isRecord(raw)) throw new EngineError('invalid_parameter')
  const t = raw.t === null || raw.t === undefined ? null : sanitizeParams(raw.t)
  const r = raw.r === null || raw.r === undefined ? null : sanitizeParams(raw.r)
  if ((raw.t != null && !t) || (raw.r != null && !r) || (!t && !r)) throw new EngineError('invalid_parameter')
  return { t, r }
}
