import type { ApiMeta, FindingView, OverviewData, RecordReading } from '@/shared/intelligence/product/types'

/** What an activity row needs to show what Meridian read into it, without knowing where it came from. */
export interface ActivityInsights {
  caip2: string
  readings: Record<string, RecordReading>
  /** The possible sessions that contain any of these records. */
  sessionsOf: (recordIds: string[]) => FindingView[]
  onOpen: (findingId: string) => void
}

export function buildInsights(data: OverviewData, meta: ApiMeta, onOpen: (findingId: string) => void): ActivityInsights {
  const sessions = data.findings.filter((f) => f.category === 'session' && f.session)
  const byRecord = new Map<string, FindingView[]>()
  for (const s of sessions) for (const id of s.session?.members ?? []) byRecord.set(id, [...(byRecord.get(id) ?? []), s])
  return {
    caip2: meta.subject.caip2,
    readings: data.readings,
    sessionsOf: (ids) => [...new Map(ids.flatMap((id) => byRecord.get(id) ?? []).map((s) => [s.id, s])).values()],
    onOpen,
  }
}
