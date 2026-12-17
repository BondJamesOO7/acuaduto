import { describe, expect, test } from 'bun:test'
import { buildWalletContext } from '../../src/shared/intelligence/context'
import { entityId } from '../../src/shared/intelligence/ids'
import { interpretContext } from '../../src/shared/intelligence/interpretation/engine'
import { sessionDetector } from '../../src/shared/intelligence/interpretation/sessions'
import type { SessionFinding } from '../../src/shared/intelligence/interpretation/types'
import { BASE, MARKET, OTHER_NET, TOK, W, W2, activityResult, dataset, ev } from '../fixtures/canon'
import { NOW, approval, at, call, ctxFrom, nativeTo, transferOut } from '../fixtures/interp'

const sessionsOf = (records: Parameters<typeof ctxFrom>[0], options?: Parameters<typeof ctxFrom>[1]) => {
  const ctx = ctxFrom(records, options)
  const r = interpretContext(ctx, { now: NOW })
  return { ctx, r, sessions: r.findings.filter((f): f is SessionFinding => f.category === 'session') }
}
const OTHER_CONTRACT = '0x7777777777777777777777777777777777777777'

describe('[fixture] sessions: approval followed by an operation (the one structural link)', () => {
  test('an approval whose spender is the contract called next is an interpretation, with the link and its evidence', () => {
    const a = approval(1)
    const b = call(5, { method: 'bet' })
    const { sessions } = sessionsOf([a, b])
    expect(sessions).toHaveLength(1)
    const s = sessions[0]
    expect(s).toMatchObject({ type: 'approval-then-operation', epistemic: 'interpretation', members: [a.id, b.id], support: [a.id] })
    expect(s.links).toMatchObject([{ from: a.id, to: b.id, kind: 'approval-spender-is-target' }])
    expect(s.links[0].evidence.map((e) => e.field)).toEqual(['approval.spender', 'to'])
    expect(s.confidence?.criteria.find((c) => c.id === 'spender-is-target-contract')).toMatchObject({ weight: 'required', met: true })
    expect(s.limitations.join(' ')).toContain('does not prove the call used the approval')
  })

  test('the level follows the criteria: low without a token movement, medium with the approved token leaving the wallet', () => {
    const a = approval(1)
    const b = call(5, { method: 'bet' })
    expect(sessionsOf([a, b]).sessions[0].confidence?.level).toBe('low')
    const e = ev(0, 1, { from: W, to: MARKET, timestamp: at(5), hash: b.hash, transaction: b.id, id: entityId.event(BASE, b.hash, 1) })
    const withToken = sessionsOf([a, b, e]).sessions[0]
    expect(withToken.confidence?.level).toBe('medium')
    expect(withToken.attributes.tokenMoved).toBe(true)
  })

  test('no session when the spender is a different contract', () => {
    expect(sessionsOf([approval(1, OTHER_CONTRACT), call(5, { method: 'bet' })]).sessions).toHaveLength(0)
  })

  test('no session when the call is outside the window, however close the order', () => {
    expect(sessionsOf([approval(1), call(1 + 61, { method: 'bet' })]).sessions).toHaveLength(0)
  })

  test('no session when a timestamp is missing: the gap cannot be measured, so the records stay separate', () => {
    expect(sessionsOf([approval(1), call(5, { method: 'bet', timestamp: null })]).sessions).toHaveLength(0)
  })

  test('a failed approval grants nothing and is not linked', () => {
    expect(sessionsOf([approval(1, MARKET, { status: 'failed' }), call(5, { method: 'bet' })]).sessions).toHaveLength(0)
  })
})

describe('[fixture] sessions: similar operations in a row are a hypothesis, never a fact', () => {
  test('thirty createMarket calls in one minute: one hypothesis capped at low, and all thirty records stay individually available', () => {
    const calls = Array.from({ length: 30 }, (_, i) => call(0, { timestamp: new Date(Date.parse(at(0)) + i * 1000).toISOString() }))
    const { ctx, r, sessions } = sessionsOf(calls)
    expect(sessions).toHaveLength(1)
    const s = sessions[0]
    expect(s).toMatchObject({ type: 'sequential-same-operation', epistemic: 'hypothesis' })
    expect(s.confidence?.level).toBe('low')
    expect(s.members).toHaveLength(30)
    expect(s.limitations.join(' ')).toContain('not proof of one activity')
    expect(s.confidence?.criteria.find((c) => c.id === 'shared-purpose-shown')).toMatchObject({ weight: 'unverifiable', met: false })
    // Nothing was merged, hidden or dropped.
    expect(Object.keys(ctx.entities.transactions)).toHaveLength(30)
    expect(ctx.sessions).toEqual({ status: 'not-evaluated', sessions: [] })
    for (const c of calls) expect(r.findings.filter((f) => f.category === 'classification' && f.records[0] === c.id)).toHaveLength(1)
    expect(new Set(s.members).size).toBe(30)
  })

  test('the same minute is not a reason: different contracts or different methods give no session', () => {
    expect(sessionsOf([call(0), call(0, { to: OTHER_CONTRACT }), call(0, { method: 'bet' })]).sessions).toHaveLength(0)
  })

  test('two createMarket calls on different contracts are not related', () => {
    expect(sessionsOf([call(0), call(1, { to: OTHER_CONTRACT })]).sessions).toHaveLength(0)
  })

  test('another transaction from the wallet in between breaks the run', () => {
    const { sessions } = sessionsOf([call(0), call(1), nativeTo(2), call(3), call(4)])
    expect(sessions.map((s) => s.members.length)).toEqual([2, 2])
  })

  test('a gap over thirty minutes splits the run, even for identical calls', () => {
    const { sessions } = sessionsOf([call(0), call(10), call(20), call(80), call(90)])
    expect(sessions.map((s) => s.members.length)).toEqual([3, 2])
  })

  test('a single call is never a session', () => {
    expect(sessionsOf([call(0)]).sessions).toHaveLength(0)
  })

  test('approvals to the run contract do not break it; they are kept as support', () => {
    const a = approval(1)
    const { sessions } = sessionsOf([call(0), a, call(3), call(6)])
    const s = sessions.find((x) => x.type === 'sequential-same-operation')
    expect(s?.members).toHaveLength(4)
    expect(s?.support).toEqual([a.id])
  })

  test('the id is anchored at the oldest member, so a session that grows with newer activity keeps it', () => {
    const base = [call(0), call(5), call(10)]
    const before = sessionsOf(base).sessions[0]
    const after = sessionsOf([...base, call(15)]).sessions[0]
    expect(after.id).toBe(before.id)
    expect(after.members).toHaveLength(4)
    expect(before.members[0]).toBe(after.members[0])
  })

  test('failed calls are counted, not hidden, and lower the criteria', () => {
    const { sessions } = sessionsOf([call(0), call(1, { status: 'failed' }), call(2)])
    expect(sessions[0].attributes.failed).toBe(1)
    expect(sessions[0].confidence?.criteria.find((c) => c.id === 'all-succeeded')?.met).toBe(false)
  })
})

describe('[fixture] sessions: other kinds of sequence', () => {
  test('successive calls to one non-token contract with different methods: a low hypothesis, only from three transactions', () => {
    const calls = [call(0, { method: 'claim' }), call(2, { method: 'stake' }), call(4, { method: 'claim' })]
    const { sessions } = sessionsOf(calls)
    expect(sessions).toMatchObject([{ type: 'successive-contract-interactions', epistemic: 'hypothesis' }])
    expect(sessionsOf(calls.slice(0, 2)).sessions).toHaveLength(0)
  })

  test('a run of one named operation is described once, not twice', () => {
    const types = sessionsOf([call(0), call(2), call(4)]).sessions.map((s) => s.type)
    expect(types).toEqual(['sequential-same-operation'])
  })

  test('calls to a token contract are left to the transfer and approval rules', () => {
    const t = (m: number) => call(m, { to: TOK, method: 'transfer' })
    const events = [transferOut(0)]
    const { sessions } = sessionsOf([t(0), t(1), t(2), ...events])
    expect(sessions.some((s) => s.type === 'successive-contract-interactions')).toBe(false)
  })

  test('three outgoing transfers to the same recipient in a row: a low hypothesis; to different recipients: none', () => {
    const same = sessionsOf([transferOut(0), transferOut(2), transferOut(4)]).sessions
    expect(same).toMatchObject([{ type: 'sequential-transfers-same-recipient', epistemic: 'hypothesis' }])
    expect(same[0].confidence?.level).toBe('low')
    expect(sessionsOf([transferOut(0), transferOut(2, OTHER_CONTRACT), transferOut(4)]).sessions).toHaveLength(0)
  })

  test('native and token transfers to one recipient are counted separately inside the same hypothesis', () => {
    const s = sessionsOf([transferOut(0), nativeTo(2), transferOut(4)]).sessions[0]
    expect(s.attributes).toMatchObject({ transfers: 3, nativeTransfers: 1, tokenTransfers: 2 })
  })
})

describe('[fixture] sessions: wallet, network and incomplete data', () => {
  test('another wallet\'s transactions are not part of the wallet context, so they cannot join its sessions', () => {
    const mine = [call(0), call(1)]
    const theirs = [call(2, { from: W2 }), call(3, { from: W2 })]
    const ctx = buildWalletContext(dataset(activityResult([...theirs, ...mine].reverse(), [])), { now: NOW })
    const r = interpretContext(ctx, { now: NOW })
    const all = r.findings.filter((f): f is SessionFinding => f.category === 'session').flatMap((s) => s.members)
    for (const t of theirs) expect(all).not.toContain(t.id)
    expect(ctx.rejected.filter((x) => x.reason === 'wallet-not-party')).toHaveLength(2)
  })

  test('records of another network are rejected and never enter a session', () => {
    const foreign = call(2, { net: OTHER_NET })
    const ctx = buildWalletContext(dataset(activityResult([call(0), call(1), foreign], [])), { now: NOW })
    const r = interpretContext(ctx, { now: NOW })
    expect(ctx.rejected.some((x) => x.reason === 'other-network')).toBe(true)
    expect(r.findings.flatMap((f) => f.records)).not.toContain(foreign.id)
    for (const f of r.findings) expect(f.chain).toBe(entityId.chain(BASE))
  })

  test('the same contract address on a second network is a different entity: sessions never span networks', () => {
    const s = interpretContext(ctxFrom([call(0), call(1)]), { now: NOW }).findings.find((f): f is SessionFinding => f.category === 'session')
    expect(s?.contracts[0]).toContain(BASE)
    expect(s?.contracts[0]).not.toContain(OTHER_NET)
  })

  test('the detector contract: id, entries and basis, with the full finding available', () => {
    const ctx = ctxFrom([call(0), call(1)])
    expect(sessionDetector.detect(ctx)).toMatchObject([{ id: expect.stringContaining('session.sequential-same-operation') as unknown as string, basis: 'session.sequential-same-operation' }])
    expect(sessionDetector.detectSessions(ctx)[0].members).toHaveLength(2)
    expect(sessionDetector.id).toBe('meridian.session-detector/1')
  })

  test('every session states its links, criteria, justification, limits and what is missing', () => {
    const { sessions } = sessionsOf([approval(1), call(5, { method: 'bet' }), call(10), call(12), transferOut(13), transferOut(15), transferOut(16)])
    expect(sessions.length).toBeGreaterThanOrEqual(2)
    for (const s of sessions) {
      expect(s.links.length).toBeGreaterThan(0)
      expect(s.confidence?.justification.length).toBeGreaterThan(0)
      expect(s.limitations.length).toBeGreaterThan(0)
      expect(s.missing.length + (s.type === 'approval-then-operation' ? 1 : 0)).toBeGreaterThan(0)
      expect(s.confidence?.level).not.toBe('high')
      expect(s.records).toEqual(s.members)
    }
  })
})
