import { toAiReadyInput } from '../../src/shared/intelligence/knowledge/ai.js'
import type { KnowledgeView } from '../../src/shared/intelligence/knowledge/engine.js'
import type { WalletKnowledge } from '../../src/shared/intelligence/knowledge/types.js'
import { allFindingViews, buildDetail, buildMeta, buildOverview, contractViews, decodePageCursor, deriveAlerts, deriveDiscoveries, pageFindings, toFindingView } from '../../src/shared/intelligence/product/index.js'
import type { ApiMeta, AskData, FindingDetail, FindingsPage, KnowledgeQueryData, OverviewData, PartialNote, StatusData, ViewOptions } from '../../src/shared/intelligence/product/index.js'
import { ReasoningError } from '../../src/shared/intelligence/reasoning/types.js'
import type { ReasoningRequest } from '../../src/shared/intelligence/reasoning/types.js'
import { MAX_QUESTION } from '../../src/shared/intelligence/reasoning/sanitize.js'
import type { KnowledgeRequest, KnowledgeResult } from '../intelligence/knowledge.js'
import type { ReasoningEngine } from '../reasoning/engine.js'
import { ApiFailure } from './errors.js'
import { GATE_MESSAGES } from './gate.js'
import type { GenerativeGate } from './gate.js'
import type { AskBody, Parsed, WalletTarget } from './parse.js'

export interface FacadeDeps {
  knowledge: { get(request: KnowledgeRequest): Promise<KnowledgeResult> }
  engines: { generative: ReasoningEngine; deterministic: ReasoningEngine }
  gate: GenerativeGate
  sources: StatusData['sources']
  limits: StatusData['limits']
  now?: () => number
}

interface Loaded {
  k: WalletKnowledge
  view: KnowledgeView
  origin: ApiMeta['origin']
  extraPartial: PartialNote[]
  options: ViewOptions
}

export interface Answered<T> {
  data: T
  meta: ApiMeta
}

/**
 * One place that turns "a wallet on a network" into the views of the API. Every endpoint goes through `load`, which reads the
 * knowledge once: while it is fresh nothing is read from a source, and requests for the same wallet that arrive together share
 * one computation. An endpoint that only reads can never reach the model: only `ask` does, and only through the gate.
 */
export function createFacade(deps: FacadeDeps) {
  const now = deps.now ?? Date.now
  const inflight = new Map<string, Promise<Loaded>>()

  async function compute(target: WalletTarget, refresh: boolean): Promise<Loaded> {
    const result = await deps.knowledge.get({ chain: target.chain.key, address: target.address, refresh })
    if (!result.view) throw new ApiFailure(result.degraded ? 'sources_unavailable' : 'knowledge_unavailable')
    const wallet = result.view.knowledge.wallet.id
    // New conclusions make older analyses of this wallet obsolete. Only this wallet's are dropped.
    if (result.ingest?.status === 'created' || result.ingest?.status === 'updated') for (const e of [deps.engines.generative, deps.engines.deterministic]) e.invalidateWallet(wallet)
    return {
      k: result.view.knowledge,
      view: result.view,
      origin: result.origin,
      extraPartial: result.degraded ? [{ section: 'activity', code: 'refresh-failed' }] : [],
      options: { explorerUrl: target.chain.explorerUrl, now: now() },
    }
  }

  function load(target: WalletTarget, refresh = false): Promise<Loaded> {
    const key = `${target.chain.caip2}:${target.address.toLowerCase()}:${refresh ? 'r' : 's'}`
    const running = inflight.get(key)
    if (running) return running
    const task = compute(target, refresh).finally(() => inflight.delete(key))
    inflight.set(key, task)
    return task
  }

  const meta = (l: Loaded) => buildMeta(l.k, l.origin, l.options, l.extraPartial)

  return {
    async overview(target: WalletTarget, refresh: boolean): Promise<Answered<OverviewData>> {
      const l = await load(target, refresh)
      return { data: buildOverview(l.k, l.options), meta: meta(l) }
    },

    async findings(p: Extract<Parsed, { kind: 'findings' }>): Promise<Answered<FindingsPage>> {
      const l = await load(p.target)
      const cursor = p.cursor ? decodePageCursor(p.cursor) : null
      if (p.cursor && !cursor) throw new ApiFailure('invalid_parameter')
      const page = pageFindings(l.k, { category: p.category, epistemic: p.epistemic, type: p.type }, cursor, p.limit)
      if (page === 'stale-cursor') throw new ApiFailure('stale_cursor')
      return { data: page, meta: meta(l) }
    },

    async finding(p: Extract<Parsed, { kind: 'finding' }>): Promise<Answered<FindingDetail>> {
      const l = await load(p.target)
      const detail = buildDetail(l.k, p.id, l.options)
      if (!detail) throw new ApiFailure('not_found')
      return { data: detail, meta: meta(l) }
    },

    async knowledgeQuery(p: Extract<Parsed, { kind: 'knowledge' }>): Promise<Answered<KnowledgeQueryData>> {
      const l = await load(p.target)
      const findingViews = (list: Array<{ id: string }>) => list.map((f) => toFindingView(l.k, l.k.findings[f.id])).filter(Boolean)
      let data: KnowledgeQueryData
      const wrap = (items: unknown[], total: number, truncated: boolean, caveats: string[]): KnowledgeQueryData => ({ query: p.query, items, total, truncated, caveats })
      switch (p.query) {
        case 'contracts': {
          const all = contractViews(l.k, l.options)
          data = wrap(all.slice(0, p.limit), all.length, all.length > p.limit, [])
          break
        }
        case 'alerts': {
          const all = deriveAlerts(l.k)
          data = wrap(all.slice(0, p.limit), all.length, all.length > p.limit, [])
          break
        }
        case 'discoveries': {
          const all = deriveDiscoveries(l.k)
          data = wrap(all.slice(0, p.limit), all.length, all.length > p.limit, [])
          break
        }
        case 'incomplete': {
          const r = l.view.incomplete()
          data = wrap(r.items, r.total, r.truncated, r.caveats)
          break
        }
        default: {
          const r =
            p.query === 'activities' ? l.view.activities({ limit: p.limit, activityType: p.activityType })
            : p.query === 'sessions' ? l.view.sessions({ limit: p.limit })
            : p.query === 'patterns' ? l.view.patterns(p.limit)
            : p.query === 'anomalies' ? l.view.anomalies(p.limit)
            : p.query === 'hypotheses' ? l.view.hypotheses(p.limit)
            : l.view.wellSupported(p.limit)
          data = wrap(findingViews(r.items), r.total, r.truncated, r.caveats)
        }
      }
      return { data, meta: meta(l) }
    },

    /** The only operation that can reach a model, and only when the gate allows it for this very request. */
    async ask(body: AskBody, authorization: string | undefined): Promise<Answered<AskData>> {
      const l = await load(body.target)
      const decision = deps.gate.decide(authorization)
      const engine = decision.allowed ? deps.engines.generative : deps.engines.deterministic
      const input = toAiReadyInput(l.k, now())
      const request: ReasoningRequest = { kind: body.kind, question: body.question, findingId: body.findingId }
      try {
        const result = await engine.analyze(input, request)
        if (!decision.allowed && result.meta.generative.status === 'unavailable') result.meta.generative.detail = GATE_MESSAGES[decision.reason]
        return { data: { result }, meta: meta(l) }
      } catch (error) {
        if (error instanceof ReasoningError) throw new ApiFailure(error.code === 'finding_not_found' ? 'not_found' : error.code === 'knowledge_unavailable' ? 'knowledge_unavailable' : 'invalid_parameter')
        throw error
      }
    },

    status(authorization: string | undefined): StatusData {
      const decision = deps.gate.decide(authorization)
      return {
        schema: 'meridian.api/1',
        chains: [{ key: 'base-sepolia', name: 'Base Sepolia', active: true }],
        sources: deps.sources,
        knowledge: { storage: 'process-memory', durable: false, shared: false, coverageLimit: 100, note: 'Analyses are kept in the memory of one server instance. They are lost on a restart and are not shared between instances.' },
        reasoning: { deterministic: true, generative: { available: decision.allowed, reason: decision.reason } },
        persistence: { conversations: 'none', alertsHistory: 'in-memory-only', note: 'Conversations are not saved. The history of alerts lasts only while the server instance holds the knowledge.' },
        limits: { ...deps.limits, questionMaxChars: MAX_QUESTION },
        time: new Date(now()).toISOString(),
      }
    },

    /** For tests and operators: the findings of a wallet without any view logic. */
    async rawFindings(target: WalletTarget) {
      return allFindingViews((await load(target)).k)
    },
  }
}

export type Facade = ReturnType<typeof createFacade>
