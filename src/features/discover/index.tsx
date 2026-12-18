import { IntelligenceGate, CoverageNote, EmptyNote, FindingCard } from '@/features/intelligence/ui'
import { KIND_LABEL } from '@/features/intelligence/describe'
import { useIntelligence } from '@/features/intelligence/useIntelligence'
import { Notice } from '@/features/wallets/parts'
import { useI18n } from '@/lib/i18n'
import type { ApiMeta, OverviewData } from '@/shared/intelligence/product/types'
import { Card } from '@/ui/Card'

interface ViewProps {
  data: OverviewData
  meta: ApiMeta
  refreshing: boolean
  onRefresh: () => void
}

/** The body of the page, with no hooks, so it can be drawn from fixtures. */
export function DiscoverView({ data, meta, refreshing, onRefresh }: ViewProps) {
  const { t } = useI18n()
  const findings = new Map(data.findings.map((f) => [f.id, f]))
  const items = data.discoveries.map((d) => ({ d, f: findings.get(d.findingId) })).filter((x): x is { d: (typeof data.discoveries)[number]; f: NonNullable<ReturnType<typeof findings.get>> } => Boolean(x.f))
  return (
    <>
      <Notice>{t('Most recent activity first. The order is not a measure of how certain a discovery is: its confidence is shown on each one.')}</Notice>
      <Card title={t('What the activity shows')}>
        <div className="space-y-4">
          {items.length === 0 ? (
            <EmptyNote insufficient={data.notes.discoveries === 'sample-insufficient'}>{t('Nothing to discover yet: no recurring patterns, relations or sequences were found in the loaded history.')}</EmptyNote>
          ) : (
            <div className="space-y-3">
              {items.map(({ d, f }) => (
                <div key={d.id}>
                  <p className="mb-1 text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{t(KIND_LABEL[d.kind])}</p>
                  <ul>
                    <FindingCard finding={f} />
                  </ul>
                </div>
              ))}
            </div>
          )}
          <CoverageNote meta={meta} onRefresh={onRefresh} refreshing={refreshing} />
        </div>
      </Card>
    </>
  )
}

/** Patterns, relations the records show, possible sequences and changes, restated from the analysis. Nothing here is ranked or recommended. */
export function Discover() {
  const t = useI18n().t
  const intel = useIntelligence()
  return (
    <section aria-labelledby="discover-title" className="space-y-4">
      <h1 id="discover-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Discover')}</h1>
      <IntelligenceGate state={intel.state} onRetry={() => void intel.refresh()}>
        {(ready) => <DiscoverView data={ready.data} meta={ready.meta} refreshing={ready.refreshing || intel.refreshing} onRefresh={() => void intel.refresh()} />}
      </IntelligenceGate>
    </section>
  )
}
