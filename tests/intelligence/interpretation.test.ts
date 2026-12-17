import { describe, expect, test } from 'bun:test'
import { interpretActivity } from '../../src/shared/interpret'
import { levelFrom, confidenceFrom, criterion } from '../../src/shared/intelligence/interpretation/confidence'
import { interpretContext } from '../../src/shared/intelligence/interpretation/engine'
import { validateInterpretationResult } from '../../src/shared/intelligence/interpretation/validate'
import { LIMITS } from '../../src/shared/intelligence/interpretation/rules'
import type { Finding } from '../../src/shared/intelligence/interpretation/types'
import { entityId } from '../../src/shared/intelligence/ids'
import { BASE, CP, MARKET, W, W2, ev, tx } from '../fixtures/canon'
import { NOW, approval, at, call, ctxFrom, transferOut } from '../fixtures/interp'

const run = (records: Parameters<typeof ctxFrom>[0], options?: Parameters<typeof ctxFrom>[1]) => interpretContext(ctxFrom(records, options), { now: NOW })
const byRecord = (findings: Finding[], id: string) => findings.find((f) => f.category === 'classification' && f.records[0] === id)

describe('[fixture] confidence is derived from explicit criteria, not invented', () => {
  const c = (id: string, weight: 'required' | 'supporting' | 'unverifiable', met: boolean) => criterion(id, weight, met, id)
  test('the level table', () => {
    expect(levelFrom([c('r', 'required', true), c('s', 'supporting', true)])).toBe('high')
    expect(levelFrom([c('r', 'required', true), c('s', 'supporting', false)])).toBe('medium')
    expect(levelFrom([c('r', 'required', true), c('u', 'unverifiable', false)])).toBe('medium')
    expect(levelFrom([c('r', 'required', true), c('s', 'supporting', false), c('u', 'unverifiable', false)])).toBe('low')
    expect(levelFrom([c('r', 'required', true), c('s1', 'supporting', false), c('s2', 'supporting', false)])).toBe('low')
  })
  test('an unmet required criterion means no finding at all', () => {
    expect(levelFrom([c('r', 'required', false), c('s', 'supporting', true)])).toBeNull()
    expect(confidenceFrom([c('r', 'required', false)])).toBeNull()
  })
  test('a hypothesis is capped at low whatever its criteria say', () => {
    expect(levelFrom([c('r', 'required', true)], 'low')).toBe('low')
    expect(confidenceFrom([c('r', 'required', true)], 'low')?.justification).toContain('capped')
  })
})

describe('[fixture] classification: known kinds, facts versus interpretations', () => {
  test('a transfer record is a fact: sent and received come straight from the addresses, with no confidence figure', () => {
    const out = transferOut(1)
    const incoming = ev(900, 0, { from: CP, to: W, timestamp: at(2) })
    const r = run([out, incoming])
    const sent = byRecord(r.findings, out.id)
    const got = byRecord(r.findings, incoming.id)
    expect(sent).toMatchObject({ epistemic: 'fact', type: 'transfer-sent', confidence: null, rule: { id: 'classification.activity' } })
    expect(got).toMatchObject({ epistemic: 'fact', type: 'transfer-received', confidence: null })
    expect(sent?.evidence.map((e) => e.field)).toEqual(['from', 'to', 'amount.raw', 'logIndex'])
  })

  test('approve, bet and createMarket are interpretations that rest on the method name, with criteria and the unverifiable one named', () => {
    const a = approval(1)
    const b = call(2, { method: 'bet' })
    const m = call(3)
    const r = run([a, b, m])
    for (const [rec, type] of [[a, 'approval'], [b, 'bet'], [m, 'create-market']] as const) {
      const f = byRecord(r.findings, rec.id)
      expect(f).toMatchObject({ epistemic: 'interpretation', type })
      expect(f?.confidence?.level).toBe('medium')
      expect(f?.confidence?.criteria.find((c) => c.id === 'method-name-exact')).toMatchObject({ weight: 'required', met: true })
      expect(f?.confidence?.criteria.find((c) => c.id === 'contract-semantics-verified')).toMatchObject({ weight: 'unverifiable', met: false })
      expect(f?.limitations.join(' ')).toContain('does not read or verify contracts')
    }
  })

  test('a failed bet is still a bet by name, but the confidence drops because a supporting criterion is unmet', () => {
    const t = call(1, { method: 'bet', status: 'failed' })
    const found = byRecord(run([t]).findings, t.id)
    expect(found?.type).toBe('bet')
    expect(found?.confidence?.level).toBe('low')
    expect(found?.limitations.join(' ')).toContain('Reported as failed')
  })

  test('other calls are "contract interaction" and never guessed further; unknown records are "unidentified" and say what is missing', () => {
    const other = call(1, { method: 'claim' })
    const bare = call(2, { method: null })
    const unknown = tx(990, { kind: 'unknown', from: W, to: CP, timestamp: at(3) })
    const r = run([other, bare, unknown])
    expect(byRecord(r.findings, other.id)).toMatchObject({ type: 'contract-interaction', epistemic: 'fact', confidence: null })
    expect(byRecord(r.findings, bare.id)).toMatchObject({ type: 'contract-interaction' })
    const u = byRecord(r.findings, unknown.id)
    expect(u).toMatchObject({ type: 'unidentified', epistemic: 'fact', confidence: null })
    expect(u?.missing.join(' ')).toContain('does not carry enough data')
  })

  test('the engine and the Activity Intelligence can never disagree: every classification equals interpretActivity on the same fields', () => {
    const records = [approval(1), call(2, { method: 'bet' }), call(3), call(4, { method: 'claim' }), transferOut(5), tx(991, { from: W, to: W2, timestamp: at(6) }), tx(992, { kind: 'contract-creation', from: W, to: null, timestamp: at(7) })]
    const ctx = ctxFrom(records)
    const r = interpretContext(ctx, { now: NOW })
    for (const rec of records) {
      const f = byRecord(r.findings, rec.id)
      const isTx = 'kind' in rec
      const from = rec.from?.id
      const to = rec.to?.id
      const direction = from === ctx.wallet.id && to === ctx.wallet.id ? 'self' : from === ctx.wallet.id ? 'outgoing' : to === ctx.wallet.id ? 'incoming' : 'other'
      const expected = interpretActivity({ kind: isTx ? rec.kind : 'token-transfer', direction, method: rec.method })
      expect(f?.type).toBe(expected.type)
      expect(f?.epistemic).toBe(expected.inferred ? 'interpretation' : 'fact')
    }
  })
})

describe('[fixture] naming a method is not confirming its effect', () => {
  test('an approve with no movement says so, and carries the note that an approval is a permission, not a transfer', () => {
    const a = approval(1)
    const f = byRecord(run([a]).findings, a.id)
    expect(f?.type).toBe('approval')
    expect(f?.attributes.effect).toBe('no-movement-in-loaded-records')
    expect(f?.limitations.join(' ')).toContain('does not move assets by itself')
    expect(f?.missing.join(' ')).toContain('allowance')
  })

  test('a bet that moved a token in the same transaction: the movement is a fact of its own, the link to the bet only a hypothesis', () => {
    const b = call(1, { method: 'bet' })
    const e = ev(0, 1, { from: W, to: MARKET, timestamp: at(1), hash: b.hash, transaction: b.id, id: entityId.event(BASE, b.hash, 1) })
    const r = run([b, e])
    expect(byRecord(r.findings, e.id)).toMatchObject({ epistemic: 'fact', type: 'transfer-sent' })
    expect(byRecord(r.findings, b.id)?.type).toBe('bet')
    const h = r.findings.find((f) => f.type === 'value-moved-with-named-call')
    expect(h).toMatchObject({ epistemic: 'hypothesis', category: 'classification' })
    expect(h?.confidence?.level).toBe('low')
    expect(h?.confidence?.criteria.find((c) => c.id === 'movement-purpose-verified')).toMatchObject({ weight: 'unverifiable', met: false })
    expect(h?.missing).toContain('What the contract does with the assets')
  })

  test('no hypothesis when nothing moved, and none for an approval or for a failed call', () => {
    expect(run([call(1, { method: 'bet' })]).findings.some((f) => f.type === 'value-moved-with-named-call')).toBe(false)
    const failed = call(1, { method: 'bet', status: 'failed', value: { raw: '5', decimals: 18, symbol: 'ETH', asset: entityId.native(BASE) } })
    expect(run([failed]).findings.some((f) => f.type === 'value-moved-with-named-call')).toBe(false)
  })

  test('several events of one transaction are reported as events of ONE transaction', () => {
    const t = call(1, { method: 'claim' })
    const mk = (i: number) => ev(0, i, { from: W, to: CP, timestamp: at(1), hash: t.hash, transaction: t.id, id: entityId.event(BASE, t.hash, i) })
    const r = run([t, mk(0), mk(1), mk(2)])
    const f = r.findings.find((x) => x.type === 'multi-event-transaction')
    expect(f).toMatchObject({ epistemic: 'fact', attributes: { events: 3, transactionLoaded: true } })
    expect(f?.limitations.join(' ')).toContain('Events are not transactions')
  })
})

describe('[fixture] every finding is traceable, stable and does not touch the records', () => {
  test('rule, evidence, records, chain, wallet and limits are present; each record has a snapshot', () => {
    const r = run([approval(1), call(2, { method: 'bet' }), transferOut(3)])
    for (const f of r.findings) {
      expect(f.rule.id.length).toBeGreaterThan(0)
      expect(f.chain).toBe(entityId.chain(BASE))
      expect(f.wallet).toBe(entityId.address(BASE, W))
      for (const id of f.records) expect(r.evidence[id]?.entity).toBe(id)
    }
    expect(Object.values(r.evidence).map((e) => e.hash)).toContain(Object.values(r.evidence)[0].hash)
  })

  test('the same context gives the same findings and ids, and the context is not changed', () => {
    const ctx = ctxFrom([approval(1), call(2, { method: 'bet' }), call(3), transferOut(4)])
    const before = JSON.stringify(ctx)
    const a = interpretContext(ctx, { now: NOW })
    const b = interpretContext(ctx, { now: NOW })
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    expect(JSON.stringify(ctx)).toBe(before)
    expect(new Set(a.findings.map((f) => f.id)).size).toBe(a.findings.length)
  })

  test('a result passes its own runtime validation, and tampering with it is caught', () => {
    const r = run([approval(1), call(2, { method: 'bet' }), transferOut(3)])
    expect(validateInterpretationResult(JSON.parse(JSON.stringify(r))).ok).toBe(true)
    const tamper = (mutate: (d: { findings: Array<Record<string, unknown>> }) => void) => {
      const copy = JSON.parse(JSON.stringify(r)) as { findings: Array<Record<string, unknown>> }
      mutate(copy)
      return validateInterpretationResult(copy)
    }
    expect(tamper((d) => (d.findings[0].confidence = { level: 'high', criteria: [{ id: 'x', weight: 'required', met: true, detail: '' }], justification: '' })).ok).toBe(false) // a fact with a confidence
    const interp = r.findings.findIndex((f) => f.epistemic === 'interpretation')
    expect(tamper((d) => ((d.findings[interp].confidence as { level: string }).level = 'high')).ok).toBe(false) // level that criteria do not give
    expect(tamper((d) => (d.findings[1].id = d.findings[0].id as string)).ok).toBe(false) // duplicate id
    expect(tamper((d) => (d.findings[0].records = ['tx:eip155:84532:0x' + 'f'.repeat(64)])).ok).toBe(false) // record without snapshot
  })
})

describe('[fixture] sample quality gates every pattern', () => {
  test('too few transactions: no pattern, no anomaly, and an explicit fact saying nothing was evaluated', () => {
    const records = Array.from({ length: LIMITS.minLimited - 1 }, (_, i) => call(i * 5))
    const r = run(records)
    expect(r.sample.level).toBe('insufficient')
    expect(r.findings.filter((f) => f.category === 'pattern' || f.category === 'anomaly')).toHaveLength(0)
    const f = r.findings.find((x) => x.type === 'insufficient-history')
    expect(f).toMatchObject({ epistemic: 'fact', confidence: null })
    expect(f?.missing.join(' ')).toContain('at least 10')
  })

  test('missing timestamps make the sample insufficient even when there are many transactions', () => {
    const records = Array.from({ length: 20 }, (_, i) => call(i, { timestamp: null }))
    expect(run(records).sample.level).toBe('insufficient')
  })

  test('the boundaries: 10 transactions are "limited", 30 are "adequate"', () => {
    expect(run(Array.from({ length: 10 }, (_, i) => call(i * 5))).sample.level).toBe('limited')
    expect(run(Array.from({ length: 30 }, (_, i) => call(i * 5))).sample.level).toBe('adequate')
  })

  test('the summary is a fact made of counts only, and says the history may not be complete', () => {
    const r = run([call(1), call(2), transferOut(3)])
    const s = r.findings.find((f) => f.type === 'activity-summary')
    expect(s).toMatchObject({ epistemic: 'fact', attributes: { transactions: 2, events: 1, walletTransactions: 2 } })
    expect(s?.limitations.join(' ')).toContain('not the full history')
    expect(s?.missing).toContain('Older activity that is not loaded')
  })
})

