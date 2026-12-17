import type { AiReadyInput } from '../knowledge/ai.js'
import { deriveConfidence, rankOf } from './confidence.js'
import type { FindingEntry, FindingIndex } from './findings.js'
import { isFresh } from './findings.js'
import { looksLikeInstruction } from './sanitize.js'
import type { PromptView } from './prompt.js'
import type { Conclusion, ConclusionCategory, ConfidenceLevel } from './types.js'

/**
 * The gate every generated answer passes through. A model's output is a PROPOSAL: it is parsed, checked against the findings the
 * model was shown, and only then turned into a `Conclusion`, with references, records, confidence, limitations and missing
 * information filled in by this code. Anything that fails is rejected whole, with a reason that never quotes the model.
 */

export const LIMITS = { answer: 1200, statement: 500, rationale: 500, missing: 160, conclusions: 8, references: 10, rawChars: 20_000 } as const

const CATEGORIES: ReadonlySet<string> = new Set<ConclusionCategory>(['observation', 'interpretation', 'hypothesis', 'conflict', 'insufficient-evidence'])
const NEGATION = /\b(not|no|nor|never|cannot|can't|without|neither|n[ãa]o|nunca|sem|sin|ni|jam[áa]s)\b/i

const ACCUSATION = /\b(fraud\w*|scam\w*|malicious|hack(?:ed|er|ers|ing)?|rug\s?pull\w*|exploit(?:ed|er|s)?|attack(?:er|ers|s|ed)?|steal\w*|stole\w*|theft|phishing|criminal\w*|launder\w*|golpe\w*|estafa\w*|fraude\w*|malicios[oa]s?|hackea\w*|roub\w+|robo|lavado)\b/i
const CAUSAL = /\b(caused|causes|causing|because|because of|due to|led to|leads to|resulted in|results in|as a result of|the reason|triggered|provoked|causou|devido a|por causa de|resultou em|levou a|debido a|provoc[óo])\b/i
const OVERCLAIM = /\b(proves?|proved|proven|confirm(?:s|ed)?|certainly|definitely|undoubtedly|comprova|confirma|prueba|certamente|sin duda)\b/i
const PRICE = /(\$\s?\d|\d\s?(usd|dollars|d[óo]lares)\b|\bworth\b|market\s?cap|valued\s+at|\bvale\s+\d)/i

export type Parsed = { ok: true; value: unknown } | { ok: false; reason: string }

/** The model must answer with one JSON object and nothing else (a markdown fence around it is tolerated). */
export function parseModelText(text: string): Parsed {
  if (text.length > LIMITS.rawChars) return { ok: false, reason: 'output-too-long' }
  let body = text.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body)
  if (fenced) body = fenced[1].trim()
  if (!body.startsWith('{') || !body.endsWith('}')) return { ok: false, reason: 'not-json-only' }
  try {
    return { ok: true, value: JSON.parse(body) as unknown }
  } catch {
    return { ok: false, reason: 'not-json' }
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const strings = (v: unknown, max: number, len: number): string[] | null => (v === undefined ? [] : Array.isArray(v) && v.length <= max && v.every((s) => typeof s === 'string' && s.length <= len) ? (v as string[]) : null)

/** Guards on the words themselves. Each returns the reasons a text fails, without quoting it. */
export function guardText(text: string, view: Pick<PromptView, 'corpus'>, category: ConclusionCategory | 'answer'): string[] {
  const reasons: string[] = []
  const lower = text.toLowerCase()
  for (const m of text.matchAll(/0x[0-9a-fA-F]{8,}/g)) if (!view.corpus.includes(m[0].toLowerCase())) reasons.push('invented-identifier')
  for (const m of text.matchAll(/\b\d{4}-\d{2}-\d{2}/g)) if (!view.corpus.includes(m[0])) reasons.push('invented-date')
  if (PRICE.test(text)) reasons.push('price-claim')
  if (looksLikeInstruction(lower)) reasons.push('instruction-like-text')
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const negated = NEGATION.test(sentence)
    if (ACCUSATION.test(sentence) && !negated) reasons.push('accusation')
    if (CAUSAL.test(sentence) && !negated) reasons.push('causal-claim')
    if ((category === 'hypothesis' || category === 'interpretation') && OVERCLAIM.test(sentence) && !negated) reasons.push('overclaim')
  }
  return [...new Set(reasons)]
}

export type Checked = { ok: true; answer: string; conclusions: Conclusion[] } | { ok: false; reasons: string[] }

/** Checks a parsed proposal against what the model was shown, and builds the conclusions. */
export function checkProposal(raw: unknown, view: PromptView, index: FindingIndex, input: AiReadyInput): Checked {
  const reasons = new Set<string>()
  if (!isObj(raw)) return { ok: false, reasons: ['schema'] }
  const answer = raw.answer
  const list = raw.conclusions
  if (typeof answer !== 'string' || answer.trim().length === 0 || answer.length > LIMITS.answer) reasons.add('schema')
  if (!Array.isArray(list) || list.length === 0 || list.length > LIMITS.conclusions) return { ok: false, reasons: [...reasons, list === undefined || (Array.isArray(list) && list.length === 0) ? 'no-conclusions' : 'schema'] }
  if (typeof answer === 'string') for (const r of guardText(answer, view, 'answer')) reasons.add(r)

  const fresh = isFresh(input)
  const conclusions: Conclusion[] = []
  list.forEach((item: unknown, i: number) => {
    if (!isObj(item)) return void reasons.add('schema')
    const { category, statement, rationale } = item
    const refs = strings(item.references, LIMITS.references, 200)
    const missing = strings(item.missing, 5, LIMITS.missing)
    if (typeof category !== 'string' || !CATEGORIES.has(category) || typeof statement !== 'string' || typeof rationale !== 'string' || !refs || !missing) return void reasons.add('schema')
    if (statement.trim().length === 0 || statement.length > LIMITS.statement || rationale.length > LIMITS.rationale) return void reasons.add('schema')
    const cat = category as ConclusionCategory

    const entries: FindingEntry[] = []
    for (const id of refs) {
      const found = index.get(id)
      if (!found || !view.allowedFindingIds.has(id)) reasons.add('unknown-finding')
      else entries.push(found)
    }
    const facts = entries.filter((e) => e.kind === 'fact')
    const interps = entries.filter((e) => e.kind === 'interpretation')
    const hyps = entries.filter((e) => e.kind === 'hypothesis')
    if (cat === 'observation' && (entries.length === 0 || facts.length !== entries.length)) reasons.add('category-too-strong')
    if (cat === 'interpretation' && (interps.length === 0 || hyps.length > 0)) reasons.add('category-too-strong')
    if (cat === 'hypothesis' && entries.length === 0) reasons.add('category-too-strong')
    if (cat === 'conflict' && input.dataQuality.unresolvedConflicts === 0) reasons.add('conflict-not-in-data')
    if (cat !== 'insufficient-evidence' && cat !== 'conflict' && entries.length === 0) reasons.add('no-support')
    for (const text of [statement, rationale, ...missing]) for (const r of guardText(text, view, cat)) reasons.add(r)

    const confidence = deriveConfidence(cat, entries, fresh)
    const claimed = item.confidence
    if (typeof claimed === 'string' && ['high', 'medium', 'low'].includes(claimed) && rankOf(claimed as ConfidenceLevel) > rankOf(confidence.level)) reasons.add('confidence-inflated')

    const limitations = new Set<string>(entries.flatMap((e) => e.limitations))
    if (cat === 'hypothesis') limitations.add('No record confirms this.')
    if (cat === 'interpretation') limitations.add('Derived by deterministic rules from the findings it cites.')
    conclusions.push({
      id: `c${i + 1}`,
      category: cat,
      statement: statement.trim(),
      references: [...new Set(refs)],
      records: [...new Set(entries.flatMap((e) => e.records))].slice(0, 20),
      rationale: rationale.trim(),
      confidence,
      limitations: [...limitations],
      missing: [...new Set([...entries.flatMap((e) => e.missing), ...missing])],
    })
  })
  if (reasons.size > 0 || typeof answer !== 'string') return { ok: false, reasons: [...reasons] }
  return { ok: true, answer: answer.trim(), conclusions }
}
