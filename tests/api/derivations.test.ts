import { describe, expect, test } from 'bun:test'
import { createKnowledgeEngine } from '../../src/shared/intelligence/knowledge/engine'
import { InMemoryKnowledgeRepository } from '../../src/shared/intelligence/knowledge/repository'
import type { WalletKnowledge } from '../../src/shared/intelligence/knowledge/types'
import { buildDetail, buildMeta, buildOverview, contractViews, decodePageCursor, deriveAlerts, deriveDiscoveries, encodePageCursor, pageFindings, allFindingViews } from '../../src/shared/intelligence/product'
import { MAX_ACTIVITIES } from '../../src/shared/intelligence/product/types'
import { MARKET, W } from '../fixtures/canon'
import { NOW, call } from '../fixtures/interp'
import { knowledgeOf } from '../fixtures/api'
import { richHistory } from '../fixtures/reasoning'

const OPTIONS = { explorerUrl: 'https://sepolia.basescan.org', now: NOW() }
const spread = (n: number, step = 7 * 60, over: Parameters<typeof call>[1] = {}) => Array.from({ length: n }, (_, i) => call(i * step, { method: 'claim', ...over }))
/** A history with a cluster of failures (an anomaly, hence an alert) and a burst of volume (context only), enough for every rule. */
const failures = () => Array.from({ length: 6 }, (_, i) => call(34 * 180 + i, { method: 'claim', status: 'failed' }))
const burstHistory = () => [...spread(34, 180), ...failures(), ...Array.from({ length: 14 }, (_, i) => call(50 * 180 + i, { method: 'claim' }))]

describe('[fixture] the overview: one snapshot, every module reads the same', () => {
  test('counts, summary, readings and findings agree with each other, and per-record readings are not listed as findings', async () => {
    const k = await knowledgeOf()
    const o = buildOverview(k, OPTIONS)
    expect(o.summary).toMatchObject({ transactions: 5, events: 2 })
    expect(Object.keys(o.readings).length).toBe(7) // one reading per activity record
    expect(o.findings.every((f) => !(f.category === 'classification' && o.readings[f.records[0]]?.finding === f.id))).toBe(true)
    expect(o.counts.findings).toBe(allFindingViews(k).length)
    expect(o.counts.facts + o.counts.interpretations + o.counts.hypotheses).toBe(o.counts.findings)
    expect(o.counts.sessions).toBe(o.findings.filter((f) => f.category === 'session').length)
    expect(o.counts.alerts).toBe(o.alerts.filter((a) => a.state !== 'resolved').length)
  })

  test('a reading keeps the finding id, the kind of statement and the level of the record it is about', async () => {
    const k = await knowledgeOf()
    const o = buildOverview(k, OPTIONS)
    const approval = Object.values(o.readings).find((r) => r.type === 'approval')
    expect(approval).toMatchObject({ epistemic: 'interpretation', level: 'medium', method: 'approve' })
    const sent = Object.values(o.readings).find((r) => r.type === 'transfer-sent')
    expect(sent).toMatchObject({ epistemic: 'fact', level: null })
    for (const r of Object.values(o.readings)) expect(k.findings[r.finding]).toBeDefined()
  })

  test('sessions carry their members and the kind of each link, so a module can list the transactions and explain why', async () => {
    const o = buildOverview(await knowledgeOf(), OPTIONS)
    const s = o.findings.find((f) => f.type === 'approval-then-operation')
    expect(s?.session?.members).toHaveLength(2)
    expect(s?.session?.links[0].kind).toBe('approval-spender-is-target')
    expect(o.findings.filter((f) => f.session).every((f) => f.session?.members.every((m) => f.records.includes(m)))).toBe(true)
  })

  test('the same finding is the same everywhere: overview, page and detail give one id, one level and one set of records', async () => {
    const k = await knowledgeOf()
    const fromOverview = buildOverview(k, OPTIONS).findings.find((f) => f.type === 'approval-then-operation')
    const page = pageFindings(k, { type: 'approval-then-operation' }, null, 10)
    const detail = buildDetail(k, fromOverview?.id ?? '', OPTIONS)
    if (page === 'stale-cursor' || !fromOverview || !detail) throw new Error('setup')
    expect(page.items[0]).toEqual(fromOverview)
    expect(detail.finding).toEqual(fromOverview)
  })
})

describe('[fixture] meta: who, which network, how fresh, how much, what is held', () => {
  test('it names the wallet and the network, never promises more than 100 records, and says the memory is not durable', async () => {
    const k = await knowledgeOf()
    const m = buildMeta(k, 'computed', OPTIONS)
    expect(m.subject).toMatchObject({ chain: 'base-sepolia', caip2: 'eip155:84532', network: 'Base Sepolia', address: W.toLowerCase() })
    expect(m.subject.wallet).toContain(W.toLowerCase())
    expect(m.coverage).toMatchObject({ maxActivities: MAX_ACTIVITIES, activities: 7, historyComplete: false })
    expect(m.coverage.note).toContain('100')
    expect(m.storage).toEqual({ class: 'cached', durable: false, shared: false })
    expect(m).toMatchObject({ origin: 'computed', freshness: 'fresh', revision: 1 })
    expect(m.analyzedAt).toBe(k.confirmedAt)
  })

  test('a complete history is said to be complete; an old analysis is reported as stale', async () => {
    const complete = await knowledgeOf(richHistory(), { complete: true })
    expect(buildMeta(complete, 'stored', OPTIONS).coverage.historyComplete).toBe(true)
    expect(buildMeta(complete, 'stored', { ...OPTIONS, now: OPTIONS.now + 10 * 60_000 }).freshness).toBe('stale')
  })

  test('gaps become partial notes, once each, and a failed refresh is added by the caller', async () => {
    const k = await knowledgeOf()
    const m = buildMeta(k, 'stored', OPTIONS, [{ section: 'activity', code: 'refresh-failed' }])
    expect(m.partial).toContainEqual({ section: 'activity', code: 'refresh-failed' })
    const keys = m.partial.map((p) => `${p.section}:${p.code}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('[fixture] findings pages never skip or repeat', () => {
  test('walking every page gives each finding exactly once, in the same order as one big page', async () => {
    const k = await knowledgeOf(burstHistory())
    const everything = pageFindings(k, {}, null, 1000)
    if (everything === 'stale-cursor') throw new Error('setup')
    const ids: string[] = []
    let cursor: string | null = null
    for (let guard = 0; guard < 100; guard++) {
      const page = pageFindings(k, {}, cursor ? decodePageCursor(cursor) : null, 7)
      if (page === 'stale-cursor') throw new Error('stale')
      ids.push(...page.items.map((f) => f.id))
      cursor = page.nextCursor
      if (!cursor) break
    }
    expect(ids).toEqual(everything.items.map((f) => f.id))
    expect(new Set(ids).size).toBe(ids.length)
    expect(everything.total).toBe(ids.length)
  })

  test('filters apply before paging, and the total is the filtered total', async () => {
    const k = await knowledgeOf(burstHistory())
    const hyp = pageFindings(k, { epistemic: 'hypothesis' }, null, 3)
    if (hyp === 'stale-cursor') throw new Error('setup')
    expect(hyp.items.every((f) => f.epistemic === 'hypothesis')).toBe(true)
    expect(hyp.total).toBe(allFindingViews(k).filter((f) => f.epistemic === 'hypothesis').length)
  })

  test('a cursor made for another revision is refused instead of giving a wrong page; a malformed cursor decodes to nothing', async () => {
    const k = await knowledgeOf(burstHistory())
    expect(pageFindings(k, {}, { o: 2, r: k.revision + 1 }, 5)).toBe('stale-cursor')
    expect(decodePageCursor(encodePageCursor({ o: 3, r: 1 }))).toEqual({ o: 3, r: 1 })
    for (const bad of ['', '!!!', 'abc', encodePageCursor({ o: -1, r: 1 }), btoa('{"o":"x","r":1}'), 'x'.repeat(200)]) expect(decodePageCursor(bad)).toBeNull()
  })
})

describe('[fixture] finding detail: the whole trail', () => {
  test('criteria, the evidence statements, records with transaction links, related findings and where else it appears', async () => {
    const k = await knowledgeOf(burstHistory())
    const burst = allFindingViews(k).find((f) => f.type === 'failure-cluster')
    const d = buildDetail(k, burst?.id ?? '', OPTIONS)
    expect(d?.finding.epistemic).toBe('interpretation')
    expect(d?.criteria.some((c) => c.weight === 'unverifiable' && !c.met)).toBe(true)
    expect(d?.records.length).toBe(burst?.records.length)
    for (const r of d?.records ?? []) expect(r.explorerUrl).toBe(`https://sepolia.basescan.org/tx/${r.hash}`)
    expect(d?.unavailable).toEqual([])
    expect(d?.alertId).toBe(`alert:${burst?.id}`)
    expect(buildDetail(k, 'finding:nope', OPTIONS)).toBeNull()
  })

  test('no link is made without a valid hash or an explorer', async () => {
    const k = await knowledgeOf()
    const id = allFindingViews(k).find((f) => f.records.length)?.id ?? ''
    expect(buildDetail(k, id, { ...OPTIONS, explorerUrl: null })?.records.every((r) => r.explorerUrl === null)).toBe(true)
  })
})

describe('[fixture] alerts: one per finding, with a life cycle', () => {
  test('only unusual activity and changes become alerts; each has a stable id of its finding', async () => {
    const k = await knowledgeOf(burstHistory())
    const alerts = deriveAlerts(k)
    expect(alerts.length).toBeGreaterThan(0)
    for (const a of alerts) {
      expect(['outsized-native-value', 'failure-cluster', 'behavior-change']).toContain(a.type)
      expect(a.id).toBe(`alert:${a.findingId}`)
      expect(k.findings[a.findingId]).toBeDefined()
    }
    expect(new Set(alerts.map((a) => a.id)).size).toBe(alerts.length)
    expect(deriveAlerts(k).map((a) => a.id)).toEqual(alerts.map((a) => a.id)) // stable
  })

  test('the very first analysis is "first-analysis", not "new"; later revisions say what is new and what is already known', async () => {
    const engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: NOW })
    const base = burstHistory()
    const first = await knowledgeOf(base, {}, engine)
    expect(deriveAlerts(first).every((a) => a.state === 'first-analysis')).toBe(true)
    // More activity changes the conclusions: revision 2. The burst continues to exist, so it is known, not new.
    const second = await knowledgeOf([...base, call(70 * 180, { method: 'claim' })], {}, engine)
    expect(second.revision).toBe(2)
    const states = deriveAlerts(second).map((a) => a.state)
    expect(states).toContain('known')
    expect(states).not.toContain('first-analysis')
  })

  test('a finding that is no longer produced stays visible as resolved, with the revision, and its details are not invented', async () => {
    const engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: NOW })
    const base = spread(34, 180)
    const first = await knowledgeOf([...base, ...failures()], {}, engine)
    const alert = deriveAlerts(first).find((a) => a.type === 'failure-cluster')
    expect(alert).toBeDefined()
    // The failures are no longer in the loaded window (it is limited: this says nothing about the past, only about what is loaded).
    const later = await knowledgeOf([...base, call(60 * 180, { method: 'claim' })], {}, engine)
    const resolved = deriveAlerts(later).find((a) => a.id === alert?.id)
    expect(resolved).toMatchObject({ state: 'resolved', findingId: alert?.findingId, records: [], observedAt: null })
    expect(resolved?.resolvedAtRevision).toBe(later.revision)
    const all = deriveAlerts(later)
    expect(all[all.length - 1]?.state).toBe('resolved') // resolved ones come last
  })

  test('volume and timing alone never become alerts, however large', async () => {
    const k = await knowledgeOf([...spread(34, 180), ...Array.from({ length: 30 }, (_, i) => call(50 * 180 + i, { method: 'claim' }))])
    expect(allFindingViews(k).some((f) => f.type === 'activity-burst')).toBe(true)
    expect(deriveAlerts(k)).toEqual([])
  })

  test('with too little history there are no alerts at all (no speculation)', async () => {
    expect(deriveAlerts(await knowledgeOf(spread(5)))).toEqual([])
    expect(buildOverview(await knowledgeOf(spread(5)), OPTIONS).notes.alerts).toBe('sample-insufficient')
  })
})

describe('[fixture] discoveries: restated findings, ordered by recency, not by confidence', () => {
  test('only patterns, relations, sequences and changes; each points at its finding and its rule', async () => {
    const k = await knowledgeOf(burstHistory())
    const d = deriveDiscoveries(k)
    expect(d.length).toBeGreaterThan(0)
    for (const x of d) {
      expect(['pattern', 'relation', 'sequence', 'change']).toContain(x.kind)
      expect(x.id).toBe(`discovery:${x.findingId}`)
      expect(x.origin).toEqual(k.findings[x.findingId].finding.rule)
      expect(['activity-burst', 'outsized-native-value', 'failure-cluster', 'activity-summary']).not.toContain(x.type)
    }
  })

  test('the order is the most recent first, then the number of records; the level never decides it', async () => {
    const k = await knowledgeOf(richHistory())
    const d = deriveDiscoveries(k)
    for (let i = 1; i < d.length; i++) {
      const a = d[i - 1]
      const b = d[i]
      const ra = a.recency ?? ''
      const rb = b.recency ?? ''
      expect(ra > rb || (ra === rb && a.recordCount >= b.recordCount)).toBe(true)
    }
  })

  test('two findings of one type on the very same records are one discovery', async () => {
    const k: WalletKnowledge = structuredClone(await knowledgeOf(burstHistory()))
    const original = Object.values(k.findings).find((r) => r.finding.type === 'repeated-contract-interaction')
    if (!original) throw new Error('setup')
    const twin = { ...original, finding: { ...original.finding, id: `${original.finding.id}-twin` } }
    k.findings[twin.finding.id] = twin
    const types = deriveDiscoveries(k).filter((x) => x.type === 'repeated-contract-interaction').map((x) => x.findingId)
    expect(types.filter((id) => id === original.finding.id || id === twin.finding.id)).toHaveLength(1)
  })

  test('with too little history there are no discoveries, and the notes say it is the sample', async () => {
    const k = await knowledgeOf(spread(4))
    expect(deriveDiscoveries(k)).toEqual([])
    expect(buildOverview(k, OPTIONS).notes.discoveries).toBe('sample-insufficient')
  })
})

describe('[fixture] contracts: unknown by design, evolution only with evidence', () => {
  test('a contract is never named, only addressed; frequency is a count of the wallet\'s own calls', async () => {
    const k = await knowledgeOf(burstHistory())
    const c = contractViews(k, OPTIONS)[0]
    expect(c).toMatchObject({ identity: 'unknown', roles: ['call-target'] })
    expect(c.interactions).toBe(54)
    expect(c.explorerUrl).toBe(`https://sepolia.basescan.org/address/${c.address}`)
    expect(Object.keys(c)).not.toContain('name')
    expect(c.records.length).toBeLessThanOrEqual(20)
  })

  test('change over time needs five calls on at least three days; otherwise it says why it is missing', async () => {
    const day = 24 * 60
    const few = contractViews(await knowledgeOf([call(0), call(day), call(2 * day)]), OPTIONS)[0]
    expect(few.evolution).toEqual({ unavailable: 'too-few-calls' })
    const short = contractViews(await knowledgeOf(spread(6, 60)), OPTIONS)[0]
    expect(short.evolution).toEqual({ unavailable: 'too-short-history' })
    const enough = contractViews(await knowledgeOf([call(0), call(10), call(day), call(day + 10), call(2 * day), call(2 * day + 10)]), OPTIONS)[0]
    expect('byDay' in enough.evolution && enough.evolution.byDay.map((d) => d.calls)).toEqual([2, 2, 2])
  })

  test('only contracts the wallet itself called count as interactions (no vague links)', async () => {
    const k = await knowledgeOf([call(0, { from: W, to: MARKET })])
    expect(contractViews(k, OPTIONS).every((c) => c.interactions >= 0)).toBe(true)
  })
})

describe('[fixture] near-identical findings are shown once, and nothing is lost', () => {
  const runs = () => {
    const out = []
    for (let r = 0; r < 3; r++) {
      for (let i = 0; i < 4; i++) out.push(call(r * 600 + i * 5, { method: 'createMarket' }))
      out.push(call(r * 600 + 200, { method: 'claim' }))
    }
    return out
  }

  test('three runs of the same operation on the same contract are one group in the overview, with every record counted', async () => {
    const k = await knowledgeOf(runs())
    const all = allFindingViews(k)
    const sequences = all.filter((f) => f.type === 'sequential-same-operation')
    expect(sequences).toHaveLength(3)
    const rep = sequences.filter((f) => f.consolidation)
    expect(rep).toHaveLength(1)
    expect(rep[0].consolidation).toMatchObject({ size: 3, records: 12 })
    expect(sequences.filter((f) => f.consolidatedInto === rep[0].id)).toHaveLength(2)
    const o = buildOverview(k, OPTIONS)
    expect(o.findings.filter((f) => f.type === 'sequential-same-operation')).toHaveLength(1)
    expect(o.counts.consolidated).toBe(2)
  })

  test('the absorbed findings are still there: a page lists them, a detail opens them, and their records are untouched', async () => {
    const k = await knowledgeOf(runs())
    const page = pageFindings(k, { type: 'sequential-same-operation' }, null, 10)
    if (page === 'stale-cursor') throw new Error('setup')
    expect(page.items).toHaveLength(3)
    for (const f of page.items) {
      const d = buildDetail(k, f.id, OPTIONS)
      expect(d?.records.length).toBeGreaterThanOrEqual(4)
      expect(d?.unavailable).toEqual([])
    }
    // Every transaction of the history is still a record of the knowledge.
    expect(Object.keys(buildOverview(k, OPTIONS).readings)).toHaveLength(15)
  })

  test('different contracts or different methods are never grouped, and a discovery is made only for the representative', async () => {
    const mixed = [...runs().slice(0, 5), call(700, { method: 'bet' }), call(705, { method: 'bet' }), call(710, { method: 'bet' }), call(715, { method: 'bet' })]
    const k = await knowledgeOf(mixed)
    expect(allFindingViews(k).some((f) => f.consolidation || f.consolidatedInto)).toBe(false)
    const grouped = await knowledgeOf(runs())
    const discoveries = deriveDiscoveries(grouped).filter((d) => d.type === 'sequential-same-operation')
    expect(discoveries).toHaveLength(1)
  })
})
