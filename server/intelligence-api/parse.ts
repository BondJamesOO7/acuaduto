import { parseAddress } from '../../src/shared/address.js'
import { lookupActiveChain } from '../../src/shared/intelligence/chain.js'
import { ACTIVITY_TYPES } from '../../src/shared/interpret.js'
import type { ActivityType } from '../../src/shared/interpret.js'
import type { ChainDescriptor } from '../../src/shared/intelligence/chain.js'
import type { KnowledgeQueryName } from '../../src/shared/intelligence/product/types.js'
import { ApiFailure } from './errors.js'

export type RawQuery = Record<string, string | string[] | undefined>

const CATEGORIES = ['classification', 'session', 'pattern', 'anomaly', 'observation'] as const
const EPISTEMICS = ['fact', 'interpretation', 'hypothesis'] as const
const QUERIES: readonly KnowledgeQueryName[] = ['contracts', 'activities', 'sessions', 'patterns', 'anomalies', 'hypotheses', 'supported', 'incomplete', 'alerts', 'discoveries']

export interface WalletTarget {
  address: string
  chain: ChainDescriptor
}

function one(query: RawQuery, name: string): string | undefined {
  const v = query[name]
  if (Array.isArray(v)) throw new ApiFailure('invalid_parameter')
  return v
}

/** The wallet and network of a request. Only the registry decides what a network is; the client names it, nothing more. */
export function parseTarget(address: unknown, chain: unknown): WalletTarget {
  const parsed = parseAddress(typeof address === 'string' ? address : undefined)
  if (!parsed) throw new ApiFailure('invalid_address')
  if (chain !== undefined && typeof chain !== 'string' && typeof chain !== 'number') throw new ApiFailure('invalid_parameter')
  const found = lookupActiveChain(typeof chain === 'string' && /^\d+$/.test(chain.trim()) ? Number(chain) : chain ?? 'base-sepolia')
  if (!found.ok) throw new ApiFailure('unsupported_chain')
  return { address: parsed, chain: found.chain }
}

function enumOf<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  if (value === undefined) return undefined
  if (!(allowed as readonly string[]).includes(value)) throw new ApiFailure('invalid_parameter')
  return value as T
}

export function checkNames(query: RawQuery, allowed: readonly string[]): void {
  for (const name of Object.keys(query)) if (!allowed.includes(name)) throw new ApiFailure('invalid_parameter')
}

const flag = (v: string | undefined): boolean => {
  if (v === undefined) return false
  if (!['1', 'true', '0', 'false'].includes(v)) throw new ApiFailure('invalid_parameter')
  return v === '1' || v === 'true'
}

export function parseLimit(v: string | undefined, fallback: number, max: number): number {
  if (v === undefined) return fallback
  if (!/^\d{1,3}$/.test(v)) throw new ApiFailure('invalid_parameter')
  const n = Number(v)
  if (n < 1 || n > max) throw new ApiFailure('invalid_parameter')
  return n
}

const FINDING_ID = /^finding:[A-Za-z0-9._:|-]{3,280}$/

export type Parsed =
  | { kind: 'overview'; target: WalletTarget; refresh: boolean }
  | { kind: 'findings'; target: WalletTarget; category?: (typeof CATEGORIES)[number]; epistemic?: (typeof EPISTEMICS)[number]; type?: string; cursor?: string; limit: number }
  | { kind: 'finding'; target: WalletTarget; id: string }
  | { kind: 'knowledge'; target: WalletTarget; query: KnowledgeQueryName; limit: number; activityType?: ActivityType }

export function parseOverview(query: RawQuery): Parsed {
  checkNames(query, ['address', 'chain', 'refresh'])
  return { kind: 'overview', target: parseTarget(one(query, 'address'), one(query, 'chain')), refresh: flag(one(query, 'refresh')) }
}

export function parseFindings(query: RawQuery): Parsed {
  checkNames(query, ['address', 'chain', 'category', 'epistemic', 'type', 'cursor', 'limit'])
  const type = one(query, 'type')
  if (type !== undefined && !/^[a-z0-9-]{1,60}$/.test(type)) throw new ApiFailure('invalid_parameter')
  const cursor = one(query, 'cursor')
  if (cursor !== undefined && !/^[A-Za-z0-9_-]{4,80}$/.test(cursor)) throw new ApiFailure('invalid_parameter')
  return {
    kind: 'findings',
    target: parseTarget(one(query, 'address'), one(query, 'chain')),
    category: enumOf(one(query, 'category'), CATEGORIES),
    epistemic: enumOf(one(query, 'epistemic'), EPISTEMICS),
    type,
    cursor,
    limit: parseLimit(one(query, 'limit'), 25, 50),
  }
}

export function parseFinding(query: RawQuery): Parsed {
  checkNames(query, ['address', 'chain', 'id'])
  const id = one(query, 'id')
  if (id === undefined || !FINDING_ID.test(id)) throw new ApiFailure('invalid_parameter')
  return { kind: 'finding', target: parseTarget(one(query, 'address'), one(query, 'chain')), id }
}

export function parseKnowledge(query: RawQuery): Parsed {
  checkNames(query, ['address', 'chain', 'query', 'limit', 'activityType'])
  const name = enumOf(one(query, 'query'), QUERIES)
  if (!name) throw new ApiFailure('invalid_parameter')
  return { kind: 'knowledge', target: parseTarget(one(query, 'address'), one(query, 'chain')), query: name, limit: parseLimit(one(query, 'limit'), 25, 50), activityType: enumOf(one(query, 'activityType'), ACTIVITY_TYPES) }
}

export interface AskBody {
  target: WalletTarget
  question?: string
  kind?: 'overview' | 'question' | 'explain'
  findingId?: string
}

const ASK_KEYS = ['address', 'chain', 'question', 'kind', 'findingId']

/** The body of an "ask" request. Strict: unknown keys are refused and every text is bounded. */
export function parseAsk(body: unknown): AskBody {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new ApiFailure('invalid_parameter')
  const b = body as Record<string, unknown>
  for (const key of Object.keys(b)) if (!ASK_KEYS.includes(key)) throw new ApiFailure('invalid_parameter')
  const text = (v: unknown, max: number): string | undefined => {
    if (v === undefined) return undefined
    if (typeof v !== 'string' || v.length > max) throw new ApiFailure('invalid_parameter')
    return v
  }
  const kind = enumOf(text(b.kind, 20), ['overview', 'question', 'explain'] as const)
  const findingId = text(b.findingId, 300)
  if (findingId !== undefined && !FINDING_ID.test(findingId)) throw new ApiFailure('invalid_parameter')
  const question = text(b.question, 2000)
  return { target: parseTarget(b.address, b.chain), question, kind, findingId }
}
