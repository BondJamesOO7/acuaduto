import type { Confidence, ConfidenceLevel, Criterion } from './types.js'

/**
 * How a confidence level is derived. There is no probability here; only a count of explicit, checkable criteria.
 *
 *   required      must all be met, or the rule does not produce a finding at all.
 *   supporting    strengthen the conclusion. Each unmet one lowers the level.
 *   unverifiable  a condition the records can never prove (for example "the contract does what its method name suggests").
 *                 A rule that depends on one can never reach "high".
 *
 *   U = number of unverifiable criteria, S = number of unmet supporting criteria
 *   high   : U = 0 and S = 0
 *   medium : (U = 0 and S = 1) or (U = 1 and S = 0)
 *   low    : anything else
 *
 * A hypothesis is capped at "low" whatever its criteria say, because nothing confirms it.
 */
export function levelFrom(criteria: Criterion[], cap: ConfidenceLevel = 'high'): ConfidenceLevel | null {
  if (criteria.some((c) => c.weight === 'required' && !c.met)) return null
  const unverifiable = criteria.filter((c) => c.weight === 'unverifiable').length
  const unmet = criteria.filter((c) => c.weight === 'supporting' && !c.met).length
  let level: ConfidenceLevel
  if (unverifiable === 0 && unmet === 0) level = 'high'
  else if ((unverifiable === 0 && unmet === 1) || (unverifiable === 1 && unmet === 0)) level = 'medium'
  else level = 'low'
  const rank = { low: 0, medium: 1, high: 2 } as const
  return rank[level] > rank[cap] ? cap : level
}

export function confidenceFrom(criteria: Criterion[], cap: ConfidenceLevel = 'high'): Confidence | null {
  const level = levelFrom(criteria, cap)
  if (level === null) return null
  const unmet = criteria.filter((c) => !c.met).map((c) => c.id)
  const met = criteria.filter((c) => c.met).map((c) => c.id)
  const capped = cap !== 'high' && level === cap ? ` The level is capped at "${cap}" for this kind of finding.` : ''
  return {
    level,
    criteria,
    justification: `Met: ${met.length ? met.join(', ') : 'none'}. Not met: ${unmet.length ? unmet.join(', ') : 'none'}.${capped}`,
  }
}

export const criterion = (id: string, weight: Criterion['weight'], met: boolean, detail: string): Criterion => ({ id, weight, met, detail })
