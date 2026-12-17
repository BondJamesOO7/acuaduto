import { ACTIVITY_TYPES } from '../../interpret.js'
import type { AiReadyInput } from '../knowledge/ai.js'
import type { FindingFacts } from './confidence.js'

/** Types of the one-per-record classifications. They are summarised in counts instead of being listed one by one. */
export const CLASSIFICATION_TYPES: ReadonlySet<string> = new Set<string>(ACTIVITY_TYPES)

export interface FindingEntry extends FindingFacts {
  /** The finding's own text (written by the engines, but it can quote a method name from outside). */
  attributes: Record<string, string | number | boolean | null>
  unmet: string[]
  justification: string | null
  rule: string | null
}

export type FindingIndex = Map<string, FindingEntry>

/** Every finding of the input, by id, with its kind taken from the section it came from (never from anything a model says). */
export function indexFindings(input: AiReadyInput): FindingIndex {
  const out: FindingIndex = new Map()
  for (const s of input.observed) {
    out.set(s.id, { id: s.id, kind: 'fact', type: s.type, description: s.description, level: null, records: s.records, limitations: s.limitations, missing: s.missing, attributes: s.attributes, unmet: [], justification: null, rule: null })
  }
  for (const s of [...input.interpreted, ...input.hypotheses]) {
    out.set(s.id, { id: s.id, kind: s.kind, type: s.type, description: s.description, level: s.confidence.level, records: s.records, limitations: s.limitations, missing: s.missing, attributes: s.attributes, unmet: s.confidence.unmet, justification: s.confidence.justification, rule: s.rule.id })
  }
  return out
}

export const isFresh = (input: AiReadyInput): boolean => input.freshness === 'fresh'
