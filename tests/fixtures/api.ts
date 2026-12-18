/**
 * FIXTURES for the Intelligence API tests. The knowledge behind them is built by the real engines from hand made records; the
 * "provider" is a scripted stand-in. None of it is real data and no test using it checks a real source or a real model.
 */
import { endpoints } from '../../server/intelligence-api/endpoints'
import { createApiRuntime } from '../../server/intelligence-api/runtime'
import type { ApiRuntime } from '../../server/intelligence-api/runtime'
import type { ApiReq, ApiRes } from '../../server/intelligence-api/handler'
import type { KnowledgeResult } from '../../server/intelligence/knowledge'
import { createKnowledgeEngine } from '../../src/shared/intelligence/knowledge/engine'
import { InMemoryKnowledgeRepository } from '../../src/shared/intelligence/knowledge/repository'
import type { WalletKnowledge } from '../../src/shared/intelligence/knowledge/types'
import { entityId } from '../../src/shared/intelligence/ids'
import { rig, richHistory } from './reasoning'
import type { Rec } from './reasoning'
import { BASE, W } from './canon'
import { NOW, ctxFrom } from './interp'

export const WALLET_ADDRESS = W
export const WALLET_ID = entityId.address(BASE, W)
export const TOKEN = 'a'.repeat(40)
export const TOKEN_32 = `${'k'.repeat(40)}-test-only`

/** A knowledge snapshot built from records (oldest first) by the real context, interpretation and knowledge engines. */
export async function knowledgeOf(records: Rec = richHistory(), options: Parameters<typeof ctxFrom>[1] = {}, engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: NOW })): Promise<WalletKnowledge> {
  const out = await engine.ingest(ctxFrom(records, options))
  if (out.status === 'rejected' || out.status === 'conflict') throw new Error(out.status)
  return out.knowledge
}

export interface FakeKnowledge {
  reads: { n: number; refreshes: number }
  service: { get(request: { chain: string | number; address: string; refresh?: boolean }): Promise<KnowledgeResult>; invalidate(): Promise<boolean> }
}

/**
 * A knowledge service that answers from records and counts how often the "sources" were read. `delayMs` lets a test start several
 * requests at once. `fail` makes it throw (an internal error), `degraded` makes it report an unreadable activity.
 */
export function fakeKnowledge(options: { records?: Rec; wallets?: Record<string, Rec>; delayMs?: number; fail?: Error; degraded?: boolean; none?: boolean } = {}): FakeKnowledge {
  const reads = { n: 0, refreshes: 0 }
  const engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: NOW })
  const stored = new Set<string>()
  // Records are made once: the fixture helpers number hashes as they go, so remaking them would make a different wallet history each time.
  const fixed = { records: options.records ?? richHistory(), wallets: options.wallets }
  return {
    reads,
    service: {
      async get(request) {
        const key = request.address.toLowerCase()
        if (options.fail) throw options.fail
        const had = stored.has(key) && !request.refresh
        if (!had) {
          reads.n += 1
          if (request.refresh) reads.refreshes += 1
          if (options.delayMs) await new Promise((r) => setTimeout(r, options.delayMs))
        }
        if (options.degraded) return { origin: 'stored', ingest: null, view: options.none ? null : await viewFor(engine, fixed, key), degraded: 'activity-unavailable' }
        const view = await viewFor(engine, fixed, key)
        stored.add(key)
        return { origin: had ? 'stored' : 'computed', ingest: null, view }
      },
      invalidate: () => Promise.resolve(true),
    },
  }
}

async function viewFor(engine: ReturnType<typeof createKnowledgeEngine>, options: { records?: Rec; wallets?: Record<string, Rec> }, address: string) {
  const records = options.wallets?.[address] ?? options.records ?? richHistory()
  const ctx = ctxFrom(records, { wallet: address })
  const out = await engine.ingest(ctx)
  if (out.status === 'rejected' || out.status === 'conflict') throw new Error(out.status)
  return engine.view(out.knowledge.key)
}

export interface Rigged {
  runtime: ApiRuntime
  handlers: ReturnType<typeof endpoints>
  knowledge: FakeKnowledge
  provider: ReturnType<typeof rig>['provider']
  generative: ReturnType<typeof rig>
}

export function makeApi(options: { env?: Record<string, string>; script?: Parameters<typeof rig>[0]; knowledge?: FakeKnowledge; knowledgeOptions?: Parameters<typeof fakeKnowledge>[0] } = {}): Rigged {
  const knowledge = options.knowledge ?? fakeKnowledge(options.knowledgeOptions)
  const generative = rig(options.script ?? [])
  const deterministic = rig(null)
  const runtime = createApiRuntime({ ...options.env }, { knowledge: knowledge.service, engines: { generative: generative.engine, deterministic: deterministic.engine }, now: NOW })
  return { runtime, handlers: endpoints(() => runtime), knowledge, provider: generative.provider, generative }
}

export interface Reply {
  status: number
  body: Record<string, unknown> & { data?: unknown; meta?: Record<string, unknown>; error?: { code: string; message: string } }
  headers: Record<string, string>
}

/** Runs a handler with a fake request and response, the way the host would. */
export async function call(handler: (req: ApiReq, res: ApiRes) => Promise<void>, req: ApiReq): Promise<Reply> {
  const out: Reply = { status: 0, body: {}, headers: {} }
  const res: ApiRes = {
    status(code) {
      out.status = code
      return res
    },
    setHeader(name, value) {
      out.headers[name.toLowerCase()] = value
    },
    json(body) {
      out.body = body as Reply['body']
    },
  }
  await handler(req, res)
  return out
}

export const get = (handler: Parameters<typeof call>[0], query: Record<string, string | string[] | undefined>, headers: ApiReq['headers'] = {}) => call(handler, { method: 'GET', query, headers })
export const post = (handler: Parameters<typeof call>[0], body: unknown, headers: ApiReq['headers'] = { 'content-type': 'application/json' }) => call(handler, { method: 'POST', body, headers })
