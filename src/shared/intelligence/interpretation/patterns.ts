import type { CanonicalTransaction } from '../types.js'
import type { EntityId } from '../ids.js'
import { confidenceFrom, criterion } from './confidence.js'
import { ANOMALY_DISCLAIMER, CONTRACT_NOTE, LIMITS, RULES } from './rules.js'
import { isZeroOrNull, makeFinding, timeMs } from './records.js'
import type { ContextView, EvidenceBook } from './records.js'
import type { Criterion, Finding, SampleQuality } from './types.js'

/**
 * Patterns and anomalies, from rules with explicit thresholds (see LIMITS). Two safeguards run through all of it:
 *  - Sample quality gates every rule. With too few transactions nothing is called a pattern; the engine says so instead.
 *  - An anomaly means "unusual compared with the history that is loaded". It never means fraud, an attack or bad intent,
 *    and each anomaly says so.
 */

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const hourOf = (ms: number) => new Date(ms).toISOString().slice(0, 13)

export function assessSample(view: ContextView): SampleQuality {
  const stamped = view.initiated.map((t) => timeMs(t.timestamp)).filter((t): t is number => t !== null)
  const total = view.initiated.length
  const share = total === 0 ? 0 : stamped.length / total
  const reasons: string[] = []
  let level: SampleQuality['level'] = 'adequate'
  if (total < LIMITS.minLimited) {
    level = 'insufficient'
    reasons.push(`Only ${total} transactions started by the wallet are loaded; at least ${LIMITS.minLimited} are needed to look for patterns.`)
  } else if (share < LIMITS.minTimestampedShare) {
    level = 'insufficient'
    reasons.push('Too many transactions have no timestamp to measure time between them.')
  } else if (total < LIMITS.minAdequate) {
    level = 'limited'
    reasons.push(`${total} transactions are loaded; at least ${LIMITS.minAdequate} are needed for concentration, change and anomaly rules.`)
  }
  const activity = view.ctx.provenance.activity
  const historyComplete = activity?.state === 'complete'
  if (!historyComplete) reasons.push('The loaded history is not known to be complete: older activity may exist.')
  return {
    level,
    walletTransactions: total,
    timestamped: stamped.length,
    events: view.events.length,
    firstTimestamp: stamped.length ? new Date(Math.min(...stamped)).toISOString() : null,
    lastTimestamp: stamped.length ? new Date(Math.max(...stamped)).toISOString() : null,
    historyComplete,
    activityState: activity?.state ?? null,
    reasons,
  }
}

const lowerMedian = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)]
}

function sampleCriteria(sample: SampleQuality, needs: 'limited' | 'adequate'): Criterion[] {
  const ok = needs === 'limited' ? sample.level !== 'insufficient' : sample.level === 'adequate'
  return [
    criterion('sample-large-enough', 'required', ok, `Sample quality is "${sample.level}" (${sample.walletTransactions} wallet transactions).`),
    criterion('history-complete', 'supporting', sample.historyComplete, 'The loaded history is known to be complete.'),
  ]
}

const contractOf = (tx: CanonicalTransaction): EntityId | null => (tx.toKind === 'contract' && tx.to ? tx.to.id : null)

/** The one fact the engine always states about the loaded activity: counts, never conclusions. */
export function summaryFact(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding {
  const days = new Map<string, number>()
  for (const t of view.initiated) {
    const ms = timeMs(t.timestamp)
    if (ms !== null) days.set(dayOf(ms), (days.get(dayOf(ms)) ?? 0) + 1)
  }
  const busiest = [...days.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]
  return makeFinding(view, book, {
    epistemic: 'fact',
    category: 'observation',
    type: 'activity-summary',
    description: `${view.transactions.length} transactions and ${view.events.length} events are loaded; ${view.initiated.length} of the transactions were started by the wallet.`,
    rule: RULES.summary,
    subject: view.wallet,
    entities: [],
    records: view.entries.map((e) => e.id),
    evidence: [],
    confidence: null,
    limitations: ['Counts cover the loaded history only. It is not the full history of the wallet.'],
    missing: sample.historyComplete ? [] : ['Older activity that is not loaded'],
    attributes: {
      transactions: view.transactions.length,
      events: view.events.length,
      walletTransactions: view.initiated.length,
      failed: view.transactions.filter((t) => t.status === 'failed').length,
      pending: view.transactions.filter((t) => t.status === 'pending').length,
      firstTimestamp: sample.firstTimestamp,
      lastTimestamp: sample.lastTimestamp,
      activeDays: days.size,
      busiestDay: busiest?.[0] ?? null,
      busiestDayCount: busiest?.[1] ?? 0,
      sampleLevel: sample.level,
    },
  })
}

export function insufficientHistoryFact(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding {
  return makeFinding(view, book, {
    epistemic: 'fact',
    category: 'observation',
    type: 'insufficient-history',
    description: 'There is not enough loaded history to look for patterns, changes or unusual activity. None were evaluated.',
    rule: RULES.insufficientHistory,
    subject: view.wallet,
    entities: [],
    records: [],
    evidence: [],
    confidence: null,
    limitations: ['This says nothing about how the wallet behaves; it only says the sample is too small.'],
    missing: sample.reasons,
    attributes: { walletTransactions: sample.walletTransactions, minimum: LIMITS.minLimited, sampleLevel: sample.level },
  })
}

/** P1. A contract that the wallet called at least three times. */
function repeatedContract(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding[] {
  const byContract = new Map<EntityId, CanonicalTransaction[]>()
  for (const t of view.initiated) {
    const c = contractOf(t)
    if (c) byContract.set(c, [...(byContract.get(c) ?? []), t])
  }
  return [...byContract.entries()]
    .filter(([, txs]) => txs.length >= LIMITS.repeatedContractMin)
    .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
    .slice(0, 10)
    .flatMap(([contract, txs]) => {
      const criteria = [...sampleCriteria(sample, 'limited'), criterion('at-least-three-calls', 'required', true, `${txs.length} calls to this contract.`), criterion('sample-adequate', 'supporting', sample.level === 'adequate', 'The sample is adequate, not only limited.')]
      const confidence = confidenceFrom(criteria)
      if (!confidence) return []
      return [
        makeFinding(view, book, {
          epistemic: 'interpretation',
          category: 'pattern',
          type: 'repeated-contract-interaction',
          description: `The wallet called the same contract ${txs.length} times in the loaded history.`,
          rule: RULES.repeatedContract,
          subject: contract,
          entities: [contract],
          records: txs.map((t) => t.id),
          evidence: [{ entity: contract, field: 'calls', value: txs.length }],
          confidence,
          limitations: [CONTRACT_NOTE, 'Repetition shows frequency, not purpose.'],
          missing: [],
          attributes: { calls: txs.length, failed: txs.filter((t) => t.status === 'failed').length, methods: [...new Set(txs.map((t) => t.method ?? ''))].join(',') },
        }),
      ]
    })
}

/** P2. Two different methods that follow each other in the wallet's own sequence at least three times. */
function recurringSequence(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding[] {
  const pairs = new Map<string, CanonicalTransaction[]>()
  const seq = view.initiated
  for (let i = 0; i + 1 < seq.length; i++) {
    const a = seq[i].method
    const b = seq[i + 1].method
    if (!a || !b || a === b) continue
    const key = `${a}>${b}`
    pairs.set(key, [...(pairs.get(key) ?? []), seq[i], seq[i + 1]])
  }
  return [...pairs.entries()]
    .filter(([, txs]) => txs.length / 2 >= LIMITS.recurringSequenceMin)
    .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
    .slice(0, 5)
    .flatMap(([key, txs]) => {
      const confidence = confidenceFrom([...sampleCriteria(sample, 'limited'), criterion('at-least-three-occurrences', 'required', true, `${txs.length / 2} occurrences.`), criterion('sample-adequate', 'supporting', sample.level === 'adequate', 'The sample is adequate.')])
      if (!confidence) return []
      return [
        makeFinding(view, book, {
          epistemic: 'interpretation',
          category: 'pattern',
          type: 'recurring-sequence',
          description: `The method "${key.split('>')[0]}" was followed by "${key.split('>')[1]}" ${txs.length / 2} times in the wallet's own transactions.`,
          rule: RULES.recurringSequence,
          subject: key,
          entities: [],
          records: [...new Set(txs.map((t) => t.id))],
          evidence: [{ entity: txs[0].id, field: 'method', value: key.split('>')[0] }],
          confidence,
          limitations: ['The methods may belong to different contracts. A recurring order is not a shared purpose.'],
          missing: [],
          attributes: { first: key.split('>')[0], then: key.split('>')[1], occurrences: txs.length / 2 },
        }),
      ]
    })
}

/** P3. More than half of the wallet's loaded transactions fall on one UTC day, over a history of at least three days. */
function concentration(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding[] {
  if (sample.level !== 'adequate') return []
  const byDay = new Map<string, CanonicalTransaction[]>()
  for (const t of view.initiated) {
    const ms = timeMs(t.timestamp)
    if (ms !== null) byDay.set(dayOf(ms), [...(byDay.get(dayOf(ms)) ?? []), t])
  }
  const days = [...byDay.keys()].sort()
  if (!days.length) return []
  const span = Math.round((Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86_400_000) + 1
  const busiest = [...byDay.entries()].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))[0]
  const share = busiest[1].length / view.initiated.length
  if (span < LIMITS.concentrationMinSpanDays || share < LIMITS.concentrationShare) return []
  const confidence = confidenceFrom([
    ...sampleCriteria(sample, 'adequate'),
    criterion('history-spans-three-days', 'required', true, `The loaded history spans ${span} days.`),
    criterion('share-at-least-half', 'required', true, `${Math.round(share * 100)}% of transactions fall on ${busiest[0]} (UTC).`),
    criterion('cause-determinable', 'unverifiable', false, 'The records do not say why activity gathered on that day.'),
    criterion('volume-explains-nothing', 'unverifiable', false, 'Many legitimate operations can be prepared and sent on one day.'),
  ])
  if (!confidence) return []
  return [
    makeFinding(view, book, {
      epistemic: 'interpretation',
      category: 'pattern',
      type: 'activity-concentration',
      description: `${busiest[1].length} of ${view.initiated.length} loaded transactions started by the wallet fall on ${busiest[0]} (UTC), within a history of ${span} days.`,
      rule: RULES.concentration,
      subject: busiest[0],
      entities: [],
      records: busiest[1].map((t) => t.id),
      evidence: [{ entity: view.wallet, field: 'busiestDay', value: busiest[0] }],
      confidence,
      limitations: ['Concentration describes when activity happened, not why.', 'Volume or timing alone is context, not a finding about the wallet.'],
      missing: ['Why activity gathered on that day'],
      attributes: { role: 'context', day: busiest[0], transactions: busiest[1].length, total: view.initiated.length, spanDays: span, sharePercent: Math.round(share * 100) },
    }),
  ]
}

/** P4. The newer half of the loaded history differs from the older half in a measurable way. */
function behaviorChange(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding[] {
  if (sample.level !== 'adequate') return []
  const seq = view.initiated
  const mid = Math.floor(seq.length / 2)
  const older = seq.slice(0, mid)
  const newer = seq.slice(mid)
  if (older.length < LIMITS.behaviorMinPerHalf || newer.length < LIMITS.behaviorMinPerHalf) return []
  const out: Finding[] = []
  const share = (txs: CanonicalTransaction[], c: EntityId) => txs.filter((t) => contractOf(t) === c).length / txs.length
  const contracts = new Set(newer.map(contractOf).filter((c): c is EntityId => c !== null))
  for (const c of [...contracts].sort()) {
    if (share(older, c) === 0 && share(newer, c) >= LIMITS.concentrationShare) {
      const conf = confidenceFrom([...sampleCriteria(sample, 'adequate'), criterion('absent-in-older-half', 'required', true, 'No call to this contract in the older half.'), criterion('majority-of-newer-half', 'required', true, `${Math.round(share(newer, c) * 100)}% of the newer half.`), criterion('cause-determinable', 'unverifiable', false, 'The records do not say why behaviour changed.')])
      if (conf)
        out.push(
          makeFinding(view, book, {
            epistemic: 'interpretation',
            category: 'pattern',
            type: 'behavior-change',
            description: 'A contract absent from the older half of the loaded history accounts for most of the newer half.',
            rule: RULES.behaviorChange,
            subject: `new-dominant-contract:${c}`,
            entities: [c],
            records: newer.filter((t) => contractOf(t) === c).map((t) => t.id),
            evidence: [{ entity: c, field: 'newerHalfSharePercent', value: Math.round(share(newer, c) * 100) }],
            confidence: conf,
            limitations: ['A change in what the wallet calls is not a change in who controls it.'],
            missing: ['Why the behaviour changed'],
            attributes: { kind: 'new-dominant-contract', older: older.length, newer: newer.length, sharePercent: Math.round(share(newer, c) * 100) },
          }),
        )
    }
  }
  const failRate = (txs: CanonicalTransaction[]) => txs.filter((t) => t.status === 'failed').length / txs.length
  const delta = failRate(newer) - failRate(older)
  if (Math.abs(delta) >= LIMITS.behaviorFailureDelta) {
    const conf = confidenceFrom([...sampleCriteria(sample, 'adequate'), criterion('failure-share-moved-by-threshold', 'required', true, `The failed share moved by ${Math.round(Math.abs(delta) * 100)} points.`), criterion('cause-determinable', 'unverifiable', false, 'The records do not say why.')])
    if (conf)
      out.push(
        makeFinding(view, book, {
          epistemic: 'interpretation',
          category: 'pattern',
          type: 'behavior-change',
          description: `The share of failed transactions ${delta > 0 ? 'rose' : 'fell'} between the older and the newer half of the loaded history.`,
          rule: RULES.behaviorChange,
          subject: 'failure-rate-shift',
          entities: [],
          records: [...older, ...newer].filter((t) => t.status === 'failed').map((t) => t.id),
          evidence: [],
          confidence: conf,
          limitations: ['Failures can come from the network, the contract or the wallet; the records do not say which.'],
          missing: ['Why transactions failed'],
          attributes: { kind: 'failure-rate-shift', olderFailedPercent: Math.round(failRate(older) * 100), newerFailedPercent: Math.round(failRate(newer) * 100) },
        }),
      )
  }
  return out
}

/** A1. An hour with at least five transactions and at least three times the typical active hour. */
function burst(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding[] {
  if (sample.level !== 'adequate') return []
  const byHour = new Map<string, CanonicalTransaction[]>()
  for (const t of view.initiated) {
    const ms = timeMs(t.timestamp)
    if (ms !== null) byHour.set(hourOf(ms), [...(byHour.get(hourOf(ms)) ?? []), t])
  }
  if (byHour.size < 3) return []
  const typical = lowerMedian([...byHour.values()].map((v) => v.length))
  return [...byHour.entries()]
    .filter(([, txs]) => txs.length >= LIMITS.burstMin && txs.length >= LIMITS.burstFactor * typical)
    .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))
    .slice(0, 3)
    .flatMap(([hour, txs]) => {
      const conf = confidenceFrom([
        ...sampleCriteria(sample, 'adequate'),
        criterion('hour-has-five-or-more', 'required', true, `${txs.length} transactions in the hour.`),
        criterion('at-least-three-times-typical', 'required', true, `The typical active hour has ${typical}.`),
        criterion('baseline-of-ten-active-hours', 'supporting', byHour.size >= 10, `${byHour.size} active hours form the baseline.`),
        criterion('cause-determinable', 'unverifiable', false, 'The records do not say why.'),
        criterion('volume-explains-nothing', 'unverifiable', false, 'Operations prepared together and confirmed one by one look the same as a burst.'),
      ])
      if (!conf) return []
      // What the structure of the hour shows: how much of it repeats one method on one contract (how batched operations look).
      const shapes = new Map<string, number>()
      for (const t of txs) shapes.set(`${contractOf(t) ?? ''}|${t.method ?? ''}`, (shapes.get(`${contractOf(t) ?? ''}|${t.method ?? ''}`) ?? 0) + 1)
      const dominant = Math.max(...shapes.values())
      const dominantPercent = Math.round((dominant / txs.length) * 100)
      return [
        makeFinding(view, book, {
          epistemic: 'interpretation',
          category: 'pattern',
          type: 'activity-burst',
          description: `${txs.length} transactions started by the wallet in one hour (${hour}:00 UTC), against a typical active hour of ${typical}. Volume alone is context, not a finding about the wallet.`,
          rule: RULES.burst,
          subject: hour,
          entities: [],
          records: txs.map((t) => t.id),
          evidence: [{ entity: view.wallet, field: 'transactionsInHour', value: txs.length }, { entity: view.wallet, field: 'sameMethodSameContractPercent', value: dominantPercent }],
          confidence: conf,
          limitations: ['Volume in a short time is context, not a finding about the wallet. Operations that are prepared together and confirmed one by one look the same.', 'Doing many legitimate operations in a row is ordinary.', ...(dominantPercent >= 80 ? ['Most of these transactions repeat one method on one contract, which is also how batched operations look.'] : [])],
          missing: ['Why activity rose in that hour'],
          attributes: { role: 'context', hour, transactions: txs.length, typicalPerActiveHour: typical, activeHours: byHour.size, sameMethodSameContractPercent: dominantPercent },
        }),
      ]
    })
}

/** A2. A native value more than ten times the typical non-zero value of the wallet's own transactions (exact arithmetic). */
function outsizedValue(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding[] {
  if (sample.level !== 'adequate') return []
  const valued = view.initiated.filter((t) => !isZeroOrNull(t.value?.raw)).map((t) => ({ t, v: BigInt(t.value?.raw ?? '0') }))
  if (valued.length < LIMITS.outsizedMinSamples) return []
  const sorted = [...valued].sort((a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : 0))
  const typical = sorted[Math.floor((sorted.length - 1) / 2)].v
  return valued
    .filter((x) => x.v > typical * LIMITS.outsizedFactor)
    .sort((a, b) => (a.v < b.v ? 1 : a.v > b.v ? -1 : 0))
    .slice(0, 3)
    .flatMap(({ t, v }) => {
      const conf = confidenceFrom([
        ...sampleCriteria(sample, 'adequate'),
        criterion('ten-or-more-valued-transactions', 'required', true, `${valued.length} transactions carry a native value.`),
        criterion('more-than-ten-times-typical', 'required', true, 'The value is more than ten times the typical one.'),
        criterion('cause-determinable', 'unverifiable', false, 'The records do not say why.'),
      ])
      if (!conf) return []
      return [
        makeFinding(view, book, {
          epistemic: 'interpretation',
          category: 'anomaly',
          type: 'outsized-native-value',
          description: 'This transaction carries a native value more than ten times the typical value among the wallet\'s own transactions.',
          rule: RULES.outsizedValue,
          subject: t.id,
          entities: [t.id],
          records: [t.id],
          evidence: [{ entity: t.id, field: 'value.raw', value: v.toString() }, { entity: view.wallet, field: 'typicalValue.raw', value: typical.toString() }],
          confidence: conf,
          limitations: [ANOMALY_DISCLAIMER, 'A larger payment is not a suspicious one.'],
          missing: [],
          attributes: { valueRaw: v.toString(), typicalRaw: typical.toString(), samples: valued.length },
        }),
      ]
    })
}

/** A3. An hour where most of the wallet's transactions failed, in a history where few usually do. */
function failureCluster(view: ContextView, book: EvidenceBook, sample: SampleQuality): Finding[] {
  if (sample.level !== 'adequate') return []
  const overall = view.initiated.filter((t) => t.status === 'failed').length / view.initiated.length
  if (overall > LIMITS.failureOverallMax) return []
  const byHour = new Map<string, CanonicalTransaction[]>()
  for (const t of view.initiated) {
    const ms = timeMs(t.timestamp)
    if (ms !== null) byHour.set(hourOf(ms), [...(byHour.get(hourOf(ms)) ?? []), t])
  }
  return [...byHour.entries()]
    .map(([hour, txs]) => ({ hour, txs, failed: txs.filter((t) => t.status === 'failed') }))
    .filter((h) => h.failed.length >= LIMITS.failureClusterMin && h.failed.length / h.txs.length >= LIMITS.failureClusterShare)
    .sort((a, b) => b.failed.length - a.failed.length || (a.hour < b.hour ? -1 : 1))
    .slice(0, 3)
    .flatMap(({ hour, txs, failed }) => {
      const conf = confidenceFrom([
        ...sampleCriteria(sample, 'adequate'),
        criterion('five-or-more-failures-in-hour', 'required', true, `${failed.length} failed in the hour.`),
        criterion('half-or-more-failed', 'required', true, `${Math.round((failed.length / txs.length) * 100)}% of that hour's transactions failed.`),
        criterion('failures-rare-elsewhere', 'required', true, `${Math.round(overall * 100)}% of all loaded transactions failed.`),
        criterion('cause-determinable', 'unverifiable', false, 'The records do not say why they failed.'),
      ])
      if (!conf) return []
      return [
        makeFinding(view, book, {
          epistemic: 'interpretation',
          category: 'anomaly',
          type: 'failure-cluster',
          description: `${failed.length} of ${txs.length} transactions started by the wallet in one hour (${hour}:00 UTC) failed, while few fail in the rest of the loaded history.`,
          rule: RULES.failureCluster,
          subject: hour,
          entities: [],
          records: failed.map((t) => t.id),
          evidence: [{ entity: view.wallet, field: 'failedInHour', value: failed.length }],
          confidence: conf,
          limitations: [ANOMALY_DISCLAIMER, 'Failures can come from the network, the contract or the wallet.'],
          missing: ['Why the transactions failed'],
          attributes: { hour, failed: failed.length, transactions: txs.length, overallFailedPercent: Math.round(overall * 100) },
        }),
      ]
    })
}

export function detectPatterns(view: ContextView, book: EvidenceBook, sample: SampleQuality): { patterns: Finding[]; anomalies: Finding[]; facts: Finding[] } {
  if (sample.level === 'insufficient') return { patterns: [], anomalies: [], facts: [insufficientHistoryFact(view, book, sample)] }
  return {
    patterns: [...repeatedContract(view, book, sample), ...recurringSequence(view, book, sample), ...concentration(view, book, sample), ...burst(view, book, sample), ...behaviorChange(view, book, sample)],
    // Volume and timing are context (patterns above). An anomaly needs more than that: an unusual value or a cluster of failures.
    anomalies: [...outsizedValue(view, book, sample), ...failureCluster(view, book, sample)],
    facts: [],
  }
}
