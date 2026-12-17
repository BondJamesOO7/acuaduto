import type { ConfidenceLevel, ConclusionCategory, ConclusionConfidence } from './types.js'

/** What the engine knows about one finding it was given. */
export interface FindingFacts {
  id: string
  kind: 'fact' | 'interpretation' | 'hypothesis'
  type: string
  description: string
  /** The deterministic level of an interpretation or hypothesis. Null for a fact. */
  level: 'high' | 'medium' | 'low' | null
  records: string[]
  limitations: string[]
  missing: string[]
}

const RANK: Record<ConfidenceLevel, number> = { none: 0, low: 1, medium: 2, high: 3 }
export const rankOf = (level: ConfidenceLevel): number => RANK[level]
const BY_RANK: ConfidenceLevel[] = ['none', 'low', 'medium', 'high']

/**
 * The only place a conclusion's confidence is decided. A conclusion is never more certain than the weakest finding it rests on:
 *  - observation: "high" as a recorded fact (it states the records, it is not probabilistic).
 *  - interpretation: the lowest level among the interpretations it rests on (facts do not lower it).
 *  - hypothesis: "low" at most, and never above the lowest level among the findings it rests on.
 *  - conflict and insufficient evidence: "none".
 * When the knowledge is not fresh, nothing is above "medium".
 */
export function deriveConfidence(category: ConclusionCategory, refs: FindingFacts[], fresh: boolean): ConclusionConfidence {
  if (category === 'insufficient-evidence' || category === 'conflict') {
    return { level: 'none', basis: 'none', derivedFrom: refs.map((r) => r.id), justification: category === 'conflict' ? 'Sources disagree; no value was chosen.' : 'The records do not allow a conclusion.' }
  }
  const levels = refs.filter((r) => r.level !== null).map((r) => RANK[r.level as 'high' | 'medium' | 'low'])
  let rank = category === 'observation' ? 3 : levels.length ? Math.min(...levels) : 1
  const notes: string[] = []
  if (category === 'hypothesis' && rank > 1) {
    rank = 1
    notes.push('A hypothesis is never above "low".')
  }
  if (!fresh && rank > 2) {
    rank = 2
    notes.push('Capped at "medium" because the knowledge is not fresh.')
  }
  const level = BY_RANK[rank]
  const basis = category === 'observation' ? 'fact' : 'derived-from-findings'
  const base = category === 'observation' ? 'States what the records show.' : `The lowest level among the findings it rests on is "${level}" before any cap.`
  return { level, basis, derivedFrom: refs.map((r) => r.id), justification: [base, ...notes].join(' ') }
}
