import { describe, expect, test } from 'bun:test'
import { interpretContext } from '../../src/shared/intelligence/interpretation/engine'
import { ANOMALY_DISCLAIMER } from '../../src/shared/intelligence/interpretation/rules'
import { entityId } from '../../src/shared/intelligence/ids'
import { BASE, MARKET } from '../fixtures/canon'
import { NOW, approval, call, ctxFrom } from '../fixtures/interp'

const DAY = 1440
const OTHER = '0x7777777777777777777777777777777777777777'
const find = (records: Parameters<typeof ctxFrom>[0], type: string, options?: Parameters<typeof ctxFrom>[1]) => interpretContext(ctxFrom(records, options), { now: NOW }).findings.filter((f) => f.type === type)
const spread = (n: number, step = 60 * 7, over: Parameters<typeof call>[1] = {}) => Array.from({ length: n }, (_, i) => call(i * step, { method: 'claim', ...over }))

describe('[fixture] patterns need a sample, and say how sure they are', () => {
  test('a contract called at least three times is a repeated interaction; two calls are not', () => {
    const records = [...spread(5, 600, { to: MARKET }), ...spread(2, 600, { to: OTHER }), ...spread(3, 600, { to: '0x8888888888888888888888888888888888888888' })].map((r, i) => ({ ...r, timestamp: new Date(Date.parse('2026-12-10T10:00:00.000Z') + i * 3_600_000).toISOString() }))
    const found = find(records, 'repeated-contract-interaction')
    expect(found.map((f) => f.attributes.calls)).toEqual([5, 3])
    expect(found.every((f) => f.epistemic === 'interpretation' && f.confidence !== null)).toBe(true)
    expect(found[0].limitations.join(' ')).toContain('frequency, not purpose')
  })

  test('the same data gives a higher level when the history is known to be complete, because that criterion is checkable', () => {
    const records = spread(32, 90)
    const partial = find(records, 'repeated-contract-interaction', { complete: false })[0]
    const complete = find(records, 'repeated-contract-interaction', { complete: true })[0]
    expect(partial.confidence?.level).toBe('medium')
    expect(complete.confidence?.level).toBe('high')
    expect(partial.confidence?.criteria.find((c) => c.id === 'history-complete')?.met).toBe(false)
  })

  test('two different methods that follow each other three times are a recurring sequence', () => {
    const records = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? approval(i * 10) : call(i * 10, { method: 'bet' })))
    const found = find(records, 'recurring-sequence')
    expect(found.some((f) => f.attributes.first === 'approve' && f.attributes.then === 'bet' && f.attributes.occurrences === 6)).toBe(true)
  })

  test('activity concentrated on one day of a longer history is described, with the cause listed as unknown', () => {
    const quiet = Array.from({ length: 10 }, (_, i) => call(i * DAY * 0.4, { method: 'claim' }))
    const busyDay = Array.from({ length: 20 }, (_, i) => call(2 * DAY + i * 10, { method: 'claim' }))
    const found = find([...quiet, ...busyDay], 'activity-concentration')
    expect(found).toHaveLength(1)
    expect(found[0].attributes).toMatchObject({ transactions: expect.any(Number) as unknown as number })
    expect(found[0].confidence?.criteria.find((c) => c.id === 'cause-determinable')).toMatchObject({ weight: 'unverifiable', met: false })
    expect(found[0].confidence?.level).not.toBe('high')
  })

  test('no concentration when everything happened on one day (a short history proves nothing), or when activity is even', () => {
    expect(find(spread(40, 10), 'activity-concentration')).toHaveLength(0)
    expect(find(spread(40, DAY / 2), 'activity-concentration')).toHaveLength(0)
  })

  test('a limited sample (10 to 29 transactions) only gets the count based rules, never concentration, change or anomalies', () => {
    const r = interpretContext(ctxFrom(spread(20, 600)), { now: NOW })
    expect(r.sample.level).toBe('limited')
    expect(r.findings.some((f) => f.category === 'anomaly' || f.type === 'activity-concentration' || f.type === 'behavior-change')).toBe(false)
    expect(r.findings.some((f) => f.type === 'repeated-contract-interaction')).toBe(true)
  })

  test('a change in behaviour: a contract absent from the older half that fills the newer half, and a shift in failures', () => {
    const older = Array.from({ length: 20 }, (_, i) => call(i * 30, { to: OTHER, method: 'claim' }))
    const newer = Array.from({ length: 20 }, (_, i) => call(2000 + i * 30, { to: MARKET, method: 'claim', status: i < 10 ? 'failed' : 'success' }))
    const found = find([...older, ...newer], 'behavior-change')
    expect(found.map((f) => f.attributes.kind).sort()).toEqual(['failure-rate-shift', 'new-dominant-contract'])
    for (const f of found) {
      expect(f.missing.join(' ')).toContain('Why')
      expect(f.confidence?.level).not.toBe('high')
    }
  })

  test('no change is reported when each half is too small', () => {
    expect(find([...spread(8, 30, { to: OTHER }), ...spread(8, 30, { to: MARKET })], 'behavior-change')).toHaveLength(0)
  })
})

describe('[fixture] anomalies are "unusual", never "malicious"', () => {
  const baseline = (hours: number, per: number) => Array.from({ length: hours * per }, (_, i) => call(Math.floor(i / per) * 60 + (i % per) * 5, { method: 'claim' }))

  test('an hour far above the typical active hour is context only: a pattern with low confidence, never an anomaly or an accusation', () => {
    const burst = Array.from({ length: 14 }, (_, i) => call(30 * 60 + i, { method: 'claim' }))
    const records = [...baseline(10, 3), ...burst]
    const found = find(records, 'activity-burst')
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ category: 'pattern', epistemic: 'interpretation', attributes: { role: 'context', transactions: 14, typicalPerActiveHour: 3, sameMethodSameContractPercent: 100 } })
    expect(found[0].confidence?.level).toBe('low')
    expect(found[0].limitations.some((l) => l.startsWith('Volume in a short time is context'))).toBe(true)
    expect(found[0].limitations.some((l) => l.includes('batched operations'))).toBe(true) // the structure is one method on one contract
    expect(found[0].description.toLowerCase()).not.toMatch(/fraud|attack|malicious|hack|scam|unusual/)
    expect(interpretContext(ctxFrom(records), { now: NOW }).findings.filter((f) => f.category === 'anomaly')).toEqual([])
  })

  test('volume and timing together still make no anomaly: a burst plus a busy day plus the same contract over and over', () => {
    const records = [...baseline(10, 3), ...Array.from({ length: 30 }, (_, i) => call(30 * 60 + i, { method: 'claim' }))]
    const r = interpretContext(ctxFrom(records), { now: NOW })
    expect(r.findings.filter((f) => f.category === 'anomaly')).toEqual([])
    expect(r.findings.filter((f) => f.attributes.role === 'context').every((f) => f.confidence?.level === 'low')).toBe(true)
  })

  test('a burst of varied methods is context too, and does not claim to be batched', () => {
    const methods = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const burst = Array.from({ length: 14 }, (_, i) => call(30 * 60 + i, { method: methods[i % methods.length] }))
    const found = find([...baseline(10, 3), ...burst], 'activity-burst')
    expect(found).toHaveLength(1)
    expect(found[0].attributes.sameMethodSameContractPercent).toBeLessThan(80)
    expect(found[0].limitations.some((l) => l.includes('batched operations'))).toBe(false)
  })

  test('steady activity has no burst, and a small bump below the threshold is ordinary', () => {
    expect(find(baseline(12, 3), 'activity-burst')).toHaveLength(0)
    expect(find([...baseline(10, 3), ...Array.from({ length: 4 }, (_, i) => call(30 * 60 + i))], 'activity-burst')).toHaveLength(0)
  })

  test('an outsized native value is detected with exact integer arithmetic, far above 2^53', () => {
    const value = (raw: string) => ({ raw, decimals: 18, symbol: 'ETH', asset: entityId.native(BASE) })
    const normal = Array.from({ length: 31 }, (_, i) => call(i * 30, { method: null, contract: false, value: value('1000000000000000000') }))
    const big = call(31 * 30, { value: value('900000000000000000000000000000000') })
    const found = find([...normal, big], 'outsized-native-value')
    expect(found).toHaveLength(1)
    expect(found[0].attributes).toMatchObject({ valueRaw: '900000000000000000000000000000000', typicalRaw: '1000000000000000000' })
    expect(found[0].limitations).toContain(ANOMALY_DISCLAIMER)
    const modest = call(31 * 30, { value: value('5000000000000000000') })
    expect(find([...normal, modest], 'outsized-native-value')).toHaveLength(0)
  })

  test('failures bunched into one hour of an otherwise healthy history are a cluster', () => {
    const healthy = spread(34, 60 * 3)
    const bad = Array.from({ length: 6 }, (_, i) => call(34 * 180 + i, { method: 'claim', status: 'failed' }))
    const found = find([...healthy, ...bad], 'failure-cluster')
    expect(found).toHaveLength(1)
    expect(found[0].limitations).toContain(ANOMALY_DISCLAIMER)
    expect(found[0].missing).toContain('Why the transactions failed')
  })

  test('a history where many transactions fail anyway has no "cluster": failing is its normal state', () => {
    const mostlyFailing = spread(40, 60 * 3, { status: 'failed' })
    expect(find(mostlyFailing, 'failure-cluster')).toHaveLength(0)
  })

  test('every anomaly in a rich history carries the disclaimer, and none claims intent', () => {
    const records = [...spread(34, 180), ...Array.from({ length: 6 }, (_, i) => call(34 * 180 + i, { method: 'claim', status: 'failed' })), ...Array.from({ length: 14 }, (_, i) => call(50 * 180 + i, { method: 'claim' }))]
    const anomalies = interpretContext(ctxFrom(records), { now: NOW }).findings.filter((f) => f.category === 'anomaly')
    expect(anomalies.length).toBeGreaterThan(0)
    for (const f of anomalies) {
      expect(f.limitations).toContain(ANOMALY_DISCLAIMER)
      expect(f.confidence?.criteria.some((c) => c.weight === 'unverifiable')).toBe(true)
    }
  })
})

describe('[fixture] cost', () => {
  test('interpreting a long history is cheap and happens once per context, not per render', () => {
    const records = Array.from({ length: 1000 }, (_, i) => call(i * 3, { method: i % 7 === 0 ? 'bet' : 'createMarket' }))
    const ctx = ctxFrom(records)
    const started = performance.now()
    const r = interpretContext(ctx, { now: NOW })
    expect(performance.now() - started).toBeLessThan(2000)
    expect(r.findings.filter((f) => f.category === 'classification')).toHaveLength(1000)
  })
})
