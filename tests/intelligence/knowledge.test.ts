import { describe, expect, test } from 'bun:test'
import { buildWalletContext } from '../../src/shared/intelligence/context'
import { entityId } from '../../src/shared/intelligence/ids'
import { INTERPRETATION_SCHEMA } from '../../src/shared/intelligence/interpretation/types'
import { createKnowledgeEngine } from '../../src/shared/intelligence/knowledge/engine'
import { knowledgeKey } from '../../src/shared/intelligence/knowledge/build'
import * as q from '../../src/shared/intelligence/knowledge/queries'
import { InMemoryKnowledgeRepository } from '../../src/shared/intelligence/knowledge/repository'
import type { KnowledgeRepository, WalletKnowledge } from '../../src/shared/intelligence/knowledge/types'
import { BASE, MARKET, OTHER_NET, W, W2, activityResult, dataset, tx } from '../fixtures/canon'
import { NOW, approval, at, call, ctxFrom, nativeTo, transferOut } from '../fixtures/interp'

const clock = (start = NOW()) => {
  let t = start
  return { now: () => t, advance: (ms: number) => (t += ms) }
}
const make = (options: { repository?: KnowledgeRepository; staleAfterMs?: number; now?: () => number } = {}) => {
  const repository = options.repository ?? new InMemoryKnowledgeRepository()
  return { repository, engine: createKnowledgeEngine({ repository, staleAfterMs: options.staleAfterMs, now: options.now ?? NOW }) }
}
const WALLET_KEY = knowledgeKey(entityId.address(BASE, W))
const history = () => [approval(1), call(5, { method: 'bet' }), call(20), call(22), call(24), transferOut(30)]
const need = async (p: ReturnType<ReturnType<typeof make>['engine']['ingest']>) => {
  const out = await p
  if (out.status === 'rejected' || out.status === 'conflict') throw new Error(out.status)
  return out
}

describe('[fixture] Knowledge Engine: creating, identifying and querying', () => {
  test('ingesting a context creates one knowledge record under a stable key that contains the network', async () => {
    const { engine } = make()
    const out = await need(engine.ingest(ctxFrom(history())))
    expect(out.status).toBe('created')
    expect(out.knowledge).toMatchObject({ key: WALLET_KEY, revision: 1, storage: 'cached', wallet: { address: W } })
    expect(WALLET_KEY).toBe(`knowledge:address:${BASE}:${W}`)
    expect((await engine.get(WALLET_KEY))?.revision).toBe(1)
  })

  test('the standard questions each return what they promise, with freshness and caveats attached', async () => {
    const { engine } = make()
    await engine.ingest(ctxFrom(history()))
    const v = await engine.view(WALLET_KEY)
    expect(v?.activities().total).toBe(history().length)
    expect(v?.activities({ activityType: 'approval' }).items.map((f) => f.type)).toEqual(['approval'])
    expect(v?.contractsByFrequency({ limit: 1 }).items[0]).toMatchObject({ address: MARKET, interactions: 4, protocol: null, identity: 'unverified' })
    expect(v?.sessions().items.map((s) => s.type)).toContain('approval-then-operation')
    expect(v?.hypotheses().items.every((f) => f.epistemic === 'hypothesis')).toBe(true)
    expect(v?.freshness).toBe('fresh')
    const inc = v?.incomplete().items[0]
    expect(inc?.sample.historyComplete).toBe(false)
    expect(inc?.freshness).toBe('fresh')
    expect(v?.incomplete().caveats).toContain('The loaded history is not known to be complete.')
  })

  test('"well supported" holds only medium or high interpretations: hypotheses, facts and low ones are never in it', async () => {
    const { engine } = make()
    await engine.ingest(ctxFrom(history()))
    const v = await engine.view(WALLET_KEY)
    const supported = v?.wellSupported().items ?? []
    expect(supported.length).toBeGreaterThan(0)
    for (const f of supported) {
      expect(f.epistemic).toBe('interpretation')
      expect(f.confidence?.level === 'medium' || f.confidence?.level === 'high').toBe(true)
    }
    expect(supported.some((f) => f.epistemic === 'hypothesis')).toBe(false)
  })

  test('the contract ranking is stable: ties are broken by address, and a limit truncates with a count', async () => {
    const { engine } = make()
    const OTHER = '0x7777777777777777777777777777777777777777'
    await engine.ingest(ctxFrom([call(0), call(1000, { to: OTHER }), call(2000), call(3000, { to: OTHER })]))
    const r = (await engine.view(WALLET_KEY))?.contractsByFrequency({ limit: 1 })
    expect(r).toMatchObject({ total: 2, truncated: true })
    expect(r?.items[0].address).toBe(MARKET) // 0x66.. sorts before 0x77.. at equal counts
  })

  test('contract knowledge never claims a protocol, and counts method names exactly', async () => {
    const { engine } = make()
    await engine.ingest(ctxFrom([call(0), call(1, { method: 'bet' }), call(2, { method: 'bet' }), call(3, { status: 'failed' })]))
    const c = (await engine.view(WALLET_KEY))?.contractsByFrequency().items[0]
    expect(c).toMatchObject({ protocol: null, identity: 'unverified', interactions: 4, failedInteractions: 1, methods: { createMarket: 2, bet: 2 } })
    expect(c?.firstInteraction).toBe(at(0))
  })
})

describe('[fixture] Knowledge Engine: no duplication, revisions, invalidation', () => {
  test('processing the same context again changes nothing: no recomputation, no new revision, one record', async () => {
    const { engine, repository } = make()
    const ctx = ctxFrom(history())
    await engine.ingest(ctx)
    const again = await need(engine.ingest(ctx))
    expect(again).toMatchObject({ status: 'unchanged', reason: 'same-context' })
    expect(again.knowledge.revision).toBe(1)
    expect(await repository.keys()).toEqual([WALLET_KEY])
    expect(Object.keys(again.knowledge.findings).length).toBe(new Set(Object.keys(again.knowledge.findings)).size)
  })

  test('new activity creates revision 2; findings that continue keep their first revision; findings that vanish are retired, not erased', async () => {
    const { engine } = make()
    const [c0, c1, c2, c3] = [call(0), call(5), call(10), call(15)]
    await engine.ingest(ctxFrom([c0, c1, c2]))
    const first = await engine.get(WALLET_KEY)
    const sessionId = Object.keys(first?.findings ?? {}).find((id) => id.includes('session.sequential-same-operation')) as string
    expect(sessionId).toBeDefined()
    const out = await need(engine.ingest(ctxFrom([c0, c1, c2, c3])))
    expect(out.status).toBe('updated')
    expect(out.knowledge.revision).toBe(2)
    expect(out.knowledge.findings[sessionId].firstSeenRevision).toBe(1)
    expect(out.knowledge.findings[sessionId].lastSeenRevision).toBe(2)
    expect(out.knowledge.findings[sessionId].finding.records.length).toBe(4)
    // The oldest call is no longer in the loaded window: the session anchored on it is not reproduced; a new one is anchored on the next.
    const shifted = await need(engine.ingest(ctxFrom([c1, c2, c3])))
    expect(shifted.knowledge.revision).toBe(3)
    expect(shifted.knowledge.findings[sessionId]).toBeUndefined()
    expect(shifted.knowledge.retired.find((r) => r.id === sessionId)).toMatchObject({ reason: 'not-reproduced', retiredAtRevision: 3, epistemic: 'hypothesis' })
    expect(Object.keys(shifted.knowledge.findings).some((id) => id.includes('session.sequential-same-operation') && id !== sessionId)).toBe(true)
    // A wallet transaction in the middle shortens the run but keeps its anchor, so the same session id continues with fewer members.
    const broken = await need(engine.ingest(ctxFrom([c1, c2, nativeTo(12), c3, call(16)])))
    expect(broken.knowledge.findings[Object.keys(shifted.knowledge.findings).find((id) => id.includes('session.sequential-same-operation')) as string]?.finding.records.length).toBe(2)
  })

  test('reading the same records again at another time is the same context: only the confirmation moves', async () => {
    const c = clock()
    const { engine } = make({ now: c.now })
    const records = history()
    await engine.ingest(ctxFrom(records))
    const confirmed = (await engine.get(WALLET_KEY))?.confirmedAt
    c.advance(120_000)
    const again = await need(engine.ingest(ctxFrom(records)))
    expect(again).toMatchObject({ status: 'unchanged', reason: 'same-context' })
    expect(again.knowledge.confirmedAt).not.toBe(confirmed)
    expect(again.knowledge.updatedAt).toBe(again.knowledge.createdAt)
  })

  test('changed facts that lead to the same conclusions do not create a revision', async () => {
    const { engine } = make()
    const t = call(0, { method: 'claim' })
    await engine.ingest(ctxFrom([t]))
    const moved = { ...t, block: t.block ? { ...t.block, number: t.block.number + 5 } : null }
    const out = await need(engine.ingest(ctxFrom([moved])))
    expect(out).toMatchObject({ status: 'unchanged', reason: 'same-content' })
    expect(out.knowledge.revision).toBe(1)
  })

  test('invalidation marks the knowledge, "check" asks for a refresh, and the next ingest recomputes and clears the mark', async () => {
    const { engine } = make()
    const ctx = ctxFrom(history())
    await engine.ingest(ctx)
    expect(await engine.check(WALLET_KEY)).toEqual({ action: 'use', reasons: [] })
    expect(await engine.invalidate(WALLET_KEY, 'user pressed refresh')).toBe(true)
    expect(await engine.check(WALLET_KEY)).toEqual({ action: 'refresh', reasons: ['invalidated'] })
    const view = await engine.view(WALLET_KEY)
    expect(view?.freshness).toBe('invalidated')
    expect(view?.activities().caveats.join(' ')).toContain('invalidated')
    const again = await need(engine.ingest(ctx))
    expect(again.status).toBe('unchanged') // same content, so no new revision...
    expect(again.knowledge.invalidated).toBeNull() // ...but it is confirmed again
    expect(await engine.check(WALLET_KEY)).toEqual({ action: 'use', reasons: [] })
  })

  test('knowledge goes stale with time, and the answers say so', async () => {
    const c = clock()
    const { engine } = make({ now: c.now, staleAfterMs: 60_000 })
    await engine.ingest(ctxFrom(history()))
    c.advance(61_000)
    expect(await engine.check(WALLET_KEY)).toEqual({ action: 'refresh', reasons: ['stale'] })
    const r = (await engine.view(WALLET_KEY))?.patterns()
    expect(r?.freshness).toBe('stale')
    expect(r?.caveats.join(' ')).toContain('may be out of date')
  })

  test('a missing wallet is "refresh: missing", and its view is null', async () => {
    const { engine } = make()
    expect(await engine.check(WALLET_KEY)).toEqual({ action: 'refresh', reasons: ['missing'] })
    expect(await engine.view(WALLET_KEY)).toBeNull()
  })
})

describe('[fixture] Knowledge Engine: isolation and evidence', () => {
  test('wallets and networks never share knowledge', async () => {
    const { engine, repository } = make()
    await engine.ingest(ctxFrom(history()))
    await engine.ingest(ctxFrom([call(0), call(1)], { wallet: W2 }))
    const keys = await repository.keys()
    // The fixture now honours the wallet option, so the second context really is another wallet: two keys, never one shared.
    expect([...keys].sort()).toEqual([WALLET_KEY, knowledgeKey(entityId.address(BASE, W2))].sort())
    expect(knowledgeKey(entityId.address(BASE, W))).not.toBe(knowledgeKey(entityId.address(OTHER_NET, W)))
    expect(knowledgeKey(entityId.address(BASE, W))).not.toBe(knowledgeKey(entityId.address(BASE, W2)))
    expect(await engine.get(knowledgeKey(entityId.address(OTHER_NET, W)))).toBeNull()
  })

  test('every finding leads back to snapshots of its original records; a missing snapshot is reported, not hidden', async () => {
    const { engine } = make()
    await engine.ingest(ctxFrom(history()))
    const v = await engine.view(WALLET_KEY)
    const id = Object.keys(v?.knowledge.findings ?? {}).find((x) => x.includes('session.approval-then-operation')) as string
    const trail = v?.evidenceFor(id)
    expect(trail?.unavailable).toEqual([])
    expect(trail?.records.map((r) => r.type)).toEqual(['transaction', 'transaction'])
    expect(trail?.records[0]).toMatchObject({ method: 'approve', status: 'success' })
    expect(v?.evidenceFor('finding:nope')).toBeNull()
    const k = structuredClone(v?.knowledge) as WalletKnowledge
    delete k.evidence[k.findings[id].finding.records[0]]
    expect(q.evidenceFor(k, id)?.unavailable).toHaveLength(1)
  })

  test('a record is a copy: changing what you read cannot change what is stored', async () => {
    const { engine } = make()
    await engine.ingest(ctxFrom(history()))
    const a = await engine.get(WALLET_KEY)
    if (!a) throw new Error('missing')
    a.findings = {}
    a.revision = 99
    expect((await engine.get(WALLET_KEY))?.revision).toBe(1)
    expect(Object.keys((await engine.get(WALLET_KEY))?.findings ?? {}).length).toBeGreaterThan(0)
  })

  test('the storage is described honestly: process memory, not durable, not shared', () => {
    const { engine } = make()
    expect(engine.storage).toMatchObject({ class: 'cached', durable: false, shared: false, scope: 'process' })
    expect(engine.storage.note).toContain('No database')
  })

  test('the repository is bounded: the oldest wallet is dropped', async () => {
    const repository = new InMemoryKnowledgeRepository(2)
    const { engine } = make({ repository })
    for (const w of ['0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222', '0x3333333333333333333333333333333333333333']) {
      await engine.ingest(buildWalletContext({ ...dataset(activityResult([tx(1, { from: w, to: MARKET, contract: true })], [])), wallet: { id: entityId.address(BASE, w), address: w } }, { now: NOW }))
    }
    expect((await repository.keys()).length).toBe(2)
  })

  test('two writers racing: the loser retries on the fresh revision instead of overwriting', async () => {
    let injected = false
    const base = new InMemoryKnowledgeRepository()
    const repository: KnowledgeRepository = {
      storage: base.storage,
      get: (k) => base.get(k),
      keys: () => base.keys(),
      remove: (k) => base.remove(k),
      markInvalid: (k, i) => base.markInvalid(k, i),
      async put(s, expected) {
        if (!injected && expected === null) {
          injected = true
          await base.put({ ...s, revision: 1, contentHash: 'other-writer', source: { ...s.source, fingerprint: 'other-writer' } }, null) // another writer got there first
        }
        return base.put(s, expected)
      },
    }
    const { engine } = make({ repository })
    const out = await need(engine.ingest(ctxFrom(history())))
    expect(out.status).toBe('updated')
    expect(out.knowledge.revision).toBe(2)
  })

  test('an interpretation that fails its own validation is rejected and nothing is stored', async () => {
    const { engine, repository } = make()
    const ctx = ctxFrom(history())
    ctx.extensions.interpretation = { schema: INTERPRETATION_SCHEMA, context: { id: ctx.id, generatedAt: ctx.generatedAt }, findings: 'broken' }
    const out = await engine.ingest(ctx)
    expect(out.status).toBe('rejected')
    expect(await repository.keys()).toEqual([])
  })

  test('as a ContextConsumer it reports ok, partial (degraded data), empty and error outcomes', async () => {
    const { engine } = make()
    expect(engine.id).toBe('meridian.knowledge-engine')
    const ok = await engine.consume(ctxFrom(history(), { complete: true }))
    expect(['ok', 'partial']).toContain(ok.status)
    if (ok.status !== 'error') expect(ok.evidence.length).toBeGreaterThan(0)
    const bad = ctxFrom(history())
    bad.extensions.interpretation = { schema: INTERPRETATION_SCHEMA, context: { id: bad.id, generatedAt: bad.generatedAt }, findings: 'broken' }
    expect((await make().engine.consume(bad)).status).toBe('error')
  })
})
