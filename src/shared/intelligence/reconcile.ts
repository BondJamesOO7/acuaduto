import type { EntityId } from './ids.js'
import type { Conflict, ConflictCandidate } from './types.js'

/**
 * Compares what several observations say about one field of one entity. A missing value (null) is "not reported", not a
 * disagreement. When two reported values differ, a conflict is returned with every candidate and where it came from, and
 * nothing is chosen. Equal values are not a conflict, even when seen twice.
 */
export function findConflict(subject: EntityId, field: string, candidates: ConflictCandidate[]): Conflict | null {
  const reported = candidates.filter((c) => c.value !== null && c.value !== undefined)
  const distinct = new Set(reported.map((c) => `${typeof c.value}:${String(c.value)}`))
  if (distinct.size < 2) return null
  // The same value seen by several origins is kept once per origin and observation, so the full picture stays visible.
  return { id: `${subject}#${field}`, subject, field, candidates: reported, resolution: 'unresolved' }
}

/** Field level comparison of several observed versions of the same record. */
export function compareObservations<T>(
  subject: EntityId,
  versions: Array<{ record: T; origin: ConflictCandidate['origin']; observedAs: string }>,
  fields: Record<string, (record: T) => string | number | null>,
): Conflict[] {
  if (versions.length < 2) return []
  const out: Conflict[] = []
  for (const [field, read] of Object.entries(fields)) {
    const conflict = findConflict(
      subject,
      field,
      versions.map((v) => ({ value: read(v.record), origin: v.origin, observedAs: v.observedAs })),
    )
    if (conflict) out.push(conflict)
  }
  return out
}
