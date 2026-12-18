import type { AiReadyInput } from '../knowledge/ai.js'
import { deriveConfidence } from './confidence.js'
import type { FindingEntry } from './findings.js'
import { CLASSIFICATION_TYPES, indexFindings, isFresh } from './findings.js'
import { cleanQuestion, neutralize } from './sanitize.js'
import { REASONING_SCHEMA, ReasoningError } from './types.js'
import type { Conclusion, ConclusionCategory, ReasoningAnswer, ReasoningKind, ReasoningRequest, SecurityFlag } from './types.js'

export interface NormalizedRequest {
  kind: ReasoningKind
  question: string | null
  findingId: string | null
  flags: SecurityFlag[]
}

/** Checks a request. The question is cleaned and cut; a finding to explain must exist in the input. Nothing here calls anything. */
export function normalizeRequest(request: ReasoningRequest | undefined, input: AiReadyInput): NormalizedRequest {
  const r = request ?? {}
  const kind: ReasoningKind = r.kind ?? (r.question ? 'question' : 'overview')
  if (kind !== 'overview' && kind !== 'question' && kind !== 'explain') throw new ReasoningError('invalid_request')
  if (r.question !== undefined && typeof r.question !== 'string') throw new ReasoningError('invalid_request')
  let question: string | null = null
  let flags: SecurityFlag[] = []
  if (kind === 'question') {
    const cleaned = cleanQuestion(r.question ?? '')
    if (cleaned.text.length === 0) throw new ReasoningError('invalid_request', 'A question needs text.')
    question = cleaned.text
    flags = cleaned.flags
  }
  let findingId: string | null = null
  if (kind === 'question' && typeof r.findingId === 'string' && r.findingId.length > 0) {
    // A follow-up question may point at the finding being discussed. It must exist; it only focuses the prompt.
    if (r.findingId.length > 300 || !indexFindings(input).has(r.findingId)) throw new ReasoningError('finding_not_found')
    findingId = r.findingId
  }
  if (kind === 'explain') {
    if (typeof r.findingId !== 'string' || r.findingId.length === 0 || r.findingId.length > 300) throw new ReasoningError('invalid_request', 'Explain needs a finding id.')
    if (!indexFindings(input).has(r.findingId)) throw new ReasoningError('finding_not_found')
    findingId = r.findingId
  }
  return { kind, question, findingId, flags }
}

export interface DeterministicOutput {
  answer: ReasoningAnswer
  /** True when these rules answer the request on their own, so no model is needed. */
  sufficient: boolean
  /** Why it was or was not enough. */
  why: string
}

const CATEGORY_OF = { fact: 'observation', interpretation: 'interpretation', hypothesis: 'hypothesis' } as const

function conclusion(i: number, category: ConclusionCategory, entries: FindingEntry[], statement: string, rationale: string, fresh: boolean, extraMissing: string[] = []): Conclusion {
  const limitations = new Set(entries.flatMap((e) => e.limitations))
  if (category === 'hypothesis') limitations.add('No record confirms this.')
  return {
    id: `c${i}`,
    category,
    statement: neutralize(statement, 500).text,
    references: entries.map((e) => e.id),
    records: [...new Set(entries.flatMap((e) => e.records))].slice(0, 20),
    rationale: neutralize(rationale, 500).text,
    confidence: deriveConfidence(category, entries, fresh),
    limitations: [...limitations],
    missing: [...new Set([...entries.flatMap((e) => e.missing), ...extraMissing])],
  }
}

const LEVEL_ORDER = { high: 0, medium: 1, low: 2 } as const
const byLevel = (a: FindingEntry, b: FindingEntry) => (LEVEL_ORDER[a.level ?? 'low'] - LEVEL_ORDER[b.level ?? 'low']) || (a.id < b.id ? -1 : 1)

const isSession = (t: string) => t.startsWith('approval-then') || t.startsWith('sequential-') || t.startsWith('successive-')
const isPattern = (t: string) => t.startsWith('repeated-') || t.startsWith('recurring-') || t === 'activity-concentration' || t === 'behavior-change'
const isAnomaly = (t: string) => t === 'activity-burst' || t === 'outsized-native-value' || t === 'failure-cluster'

interface Intent {
  id: string
  re: RegExp
  pick: (f: FindingEntry) => boolean
  label: string
}

/** Multilingual (English, Portuguese, Spanish) keywords: the only "understanding" of free text the deterministic rules have. */
const INTENTS: Intent[] = [
  { id: 'sessions', re: /sess?(?:ion|iones|ión|ão|ões)|sequen(?:ce|ces|cia|cias|cial)|sequência|relacionad|related/i, pick: (f) => isSession(f.type), label: 'activity sessions' },
  { id: 'patterns', re: /pattern|padr(?:ão|ões|ao|oes)|patr(?:ón|ones)|recurr|repetit|repetid|frequen/i, pick: (f) => isPattern(f.type), label: 'patterns' },
  { id: 'anomalies', re: /anomal|unusual|incomum|inusual|burst|spike|estranh|raro/i, pick: (f) => isAnomaly(f.type), label: 'unusual activity' },
  { id: 'contracts', re: /contract|contrato/i, pick: (f) => f.type === 'repeated-contract-interaction' || f.type === 'successive-contract-interactions', label: 'contract interactions' },
  { id: 'approvals', re: /approv|aprova|aprob/i, pick: (f) => f.type === 'approval' || f.type === 'approval-then-operation', label: 'approvals' },
  { id: 'hypotheses', re: /hypothes|hip[óo]te|possible|poss[ií]vel|posible|unconfirmed|n[ãa]o confirmad|no confirmad/i, pick: (f) => f.kind === 'hypothesis', label: 'unconfirmed possibilities' },
]
/** A follow-up about the finding being discussed (English, Portuguese, Spanish). */
const FOLLOW_UP = /(?<![\p{L}])(why|how|explain|more|details?|mean|means|por\s?qu[eêé]|porque|como|explica\w*|explique|detalh\w*|mais|significa|c[óo]mo|m[áa]s|detalle\w*)(?![\p{L}])/iu
/** "What happened recently?" (English, Portuguese, Spanish). */
const RECENT = /(?<![\p{L}])(recent\w*|reciente\w*|latest|lately|last|what happened|[úu]ltim\w*|aconteceu|qu[ée] pas[óo]|ha pasado)(?![\p{L}])/iu
const INCOMPLETE = /incomplet|missing|falta|faltan|out of date|outdated|stale|desatualiz|desactualiz|how complete|completo\?/i

const baseAnswer = (input: AiReadyInput, kind: ReasoningKind): Omit<ReasoningAnswer, 'status' | 'answer' | 'conclusions'> => ({
  schema: REASONING_SCHEMA,
  subject: input.subject,
  kind,
  origin: 'deterministic',
  dataNotes: input.dataQuality.caveats,
})

function counts(input: AiReadyInput): string {
  const tally: Record<string, number> = {}
  for (const s of [...input.observed, ...input.interpreted, ...input.hypotheses]) if (CLASSIFICATION_TYPES.has(s.type)) tally[s.type] = (tally[s.type] ?? 0) + 1
  const parts = Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${n} ${t}`)
  return parts.length ? `Records identified: ${parts.join(', ')}.` : ''
}

function overview(input: AiReadyInput, kind: ReasoningKind): DeterministicOutput {
  const index = indexFindings(input)
  const fresh = isFresh(input)
  const all = [...index.values()]
  const conclusions: Conclusion[] = []
  let i = 0
  const add = (c: ReturnType<typeof conclusion>) => conclusions.push(c)
  const summary = all.find((f) => f.type === 'activity-summary')
  if (summary) add(conclusion(++i, 'observation', [summary], summary.description, 'Counts over the loaded records.', fresh))
  const shortage = all.find((f) => f.type === 'insufficient-history')
  if (shortage) add(conclusion(++i, 'insufficient-evidence', [shortage], 'There is not enough loaded history to look for patterns, changes or unusual activity.', 'The sample is below the minimum the rules need.', fresh))
  for (const f of all.filter((x) => x.kind === 'interpretation' && !CLASSIFICATION_TYPES.has(x.type)).sort(byLevel).slice(0, 6)) add(conclusion(++i, 'interpretation', [f], f.description, f.justification ?? 'Derived by a named rule.', fresh))
  for (const f of all.filter((x) => x.kind === 'hypothesis' && x.type !== 'value-moved-with-named-call').sort(byLevel).slice(0, 4)) add(conclusion(++i, 'hypothesis', [f], `Possible, not confirmed: ${f.description}`, f.justification ?? 'No record confirms it.', fresh))
  const moved = all.filter((x) => x.type === 'value-moved-with-named-call').slice(0, 2)
  for (const f of moved) add(conclusion(++i, 'hypothesis', [f], `Possible, not confirmed: ${f.description}`, f.justification ?? 'No record confirms it.', fresh))
  if (input.dataQuality.unresolvedConflicts > 0) add(conclusion(++i, 'conflict', [], 'Some conflicts between sources are unresolved; no value was chosen.', 'Reported by the Context Engine.', fresh))
  if (conclusions.length === 0) {
    add(conclusion(1, 'insufficient-evidence', [], 'There are no findings for this wallet in the loaded history.', 'Nothing was identified.', fresh))
    return { answer: { ...baseAnswer(input, kind), status: 'insufficient', answer: 'There is nothing to analyse yet: no findings exist for this wallet in the loaded history.', conclusions }, sufficient: true, why: 'no findings' }
  }
  const onlyGaps = conclusions.every((c) => c.category === 'insufficient-evidence')
  const text = onlyGaps ? 'There is not enough loaded history to say more: no patterns, sessions or interpretations could be evaluated.' : [counts(input), `${conclusions.filter((c) => c.category === 'interpretation').length} interpretation(s) and ${conclusions.filter((c) => c.category === 'hypothesis').length} unconfirmed possibility(ies) follow, each with its confidence and the findings behind it.`].filter(Boolean).join(' ')
  return { answer: { ...baseAnswer(input, kind), status: onlyGaps ? 'insufficient' : 'answered', answer: text, conclusions }, sufficient: true, why: 'overview from findings' }
}

function explain(input: AiReadyInput, findingId: string, kind: ReasoningKind = 'explain'): DeterministicOutput {
  const f = indexFindings(input).get(findingId) as FindingEntry
  const fresh = isFresh(input)
  const category = CATEGORY_OF[f.kind]
  const rationale = f.kind === 'fact' ? 'Read directly from the records.' : (f.justification ?? 'Derived by a named rule.')
  const c = conclusion(1, category, [f], f.description, rationale, fresh)
  const text = f.kind === 'fact' ? 'This is a fact: the records state it.' : f.kind === 'interpretation' ? `This is an interpretation by rule ${f.rule ?? ''}, with confidence "${f.level ?? ''}".` : `This is an unconfirmed possibility (rule ${f.rule ?? ''}); no record confirms it.`
  return { answer: { ...baseAnswer(input, kind), status: 'answered', answer: text, conclusions: [c] }, sufficient: true, why: 'explanation of one finding' }
}

function question(input: AiReadyInput, q: string): DeterministicOutput {
  const index = indexFindings(input)
  const fresh = isFresh(input)
  const all = [...index.values()]
  const matched = INTENTS.filter((t) => t.re.test(q))
  const incomplete = INCOMPLETE.test(q)
  const recent = RECENT.test(q)
  if (matched.length === 0 && !incomplete && !recent) {
    const o = overview(input, 'question')
    return { ...o, sufficient: false, why: 'the question is not one the rules recognise' }
  }
  const conclusions: Conclusion[] = []
  let i = 0
  const seen = new Set<string>()
  for (const intent of matched) {
    for (const f of all.filter(intent.pick).sort(byLevel)) {
      if (seen.has(f.id) || conclusions.length >= 8) continue
      seen.add(f.id)
      conclusions.push(conclusion(++i, CATEGORY_OF[f.kind], [f], f.kind === 'hypothesis' ? `Possible, not confirmed: ${f.description}` : f.description, f.justification ?? 'Read directly from the records.', fresh))
    }
  }
  if (recent) {
    const summary = all.find((f) => f.type === 'activity-summary')
    if (summary) conclusions.push(conclusion(++i, 'observation', [summary], summary.description, 'Counts over the loaded records.', fresh))
    // The latest records, by the time the indexer gave them (records without a time are left out, not guessed).
    const stamped = all
      .filter((f) => CLASSIFICATION_TYPES.has(f.type) && f.records[0] && input.evidence[f.records[0]]?.timestamp)
      .sort((a, b) => (input.evidence[b.records[0]]?.timestamp ?? '').localeCompare(input.evidence[a.records[0]]?.timestamp ?? '') || (a.id < b.id ? -1 : 1))
      .slice(0, 5)
    for (const f of stamped) if (!seen.has(f.id) && conclusions.length < 8) conclusions.push(conclusion(++i, CATEGORY_OF[f.kind], [f], f.description, f.justification ?? 'Read directly from the records.', fresh))
  }
  if (incomplete) {
    const withMissing = all.filter((f) => f.missing.length > 0).slice(0, 8)
    const missing = [...new Set(withMissing.flatMap((f) => f.missing))].slice(0, 5)
    conclusions.push(conclusion(++i, 'insufficient-evidence', withMissing, 'Some information is missing or may be out of date. See the notes and the list of what is missing.', 'Collected from the data quality report and from what each finding lists as missing.', fresh, missing))
  }
  if (conclusions.length === 0) {
    conclusions.push(conclusion(1, 'insufficient-evidence', [], 'No findings of that kind were identified in the loaded history. That is not proof that none exist: the history may be partial or too small.', 'No finding of that kind exists in the input.', fresh))
  }
  const insufficient = input.dataQuality.sample.level === 'insufficient' && conclusions.every((c) => c.category === 'insufficient-evidence')
  return { answer: { ...baseAnswer(input, 'question'), status: insufficient ? 'insufficient' : 'answered', answer: `Found ${conclusions.filter((c) => c.references.length > 0).length} relevant finding(s).`, conclusions }, sufficient: true, why: 'matched a known kind of question' }
}

/** The answer the fixed rules can give without any model. For free-form questions it is also the safe fallback. */
export function deterministicAnswer(input: AiReadyInput, request: NormalizedRequest): DeterministicOutput {
  if (request.kind === 'explain' && request.findingId) return explain(input, request.findingId)
  if (request.kind === 'question' && request.question && request.findingId && FOLLOW_UP.test(request.question) && !INTENTS.some((t) => t.re.test(request.question as string))) return explain(input, request.findingId, 'question')
  if (request.kind === 'question' && request.question) return question(input, request.question)
  return overview(input, request.kind)
}
