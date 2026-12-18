import { Loader2 } from 'lucide-react'
import { Link } from '@/app/router'
import { useI18n } from '@/lib/i18n'
import type { FindingView, OverviewData } from '@/shared/intelligence/product/types'
import { Card } from '@/ui/Card'
import { CoverageNote, EmptyNote, FindingCard, apiErrorText } from './ui'
import type { IntelligenceState } from './useIntelligence'

/** The findings worth a first look: what needs attention, then relations the records show, then patterns, then possibilities. */
export function highlights(data: OverviewData, limit = 3): FindingView[] {
  const byId = new Map(data.findings.map((f) => [f.id, f]))
  const alerted = data.alerts.filter((a) => a.state !== 'resolved').map((a) => byId.get(a.findingId))
  const rank = (f: FindingView): number => (f.epistemic === 'interpretation' && f.category === 'session' ? 1 : f.epistemic === 'interpretation' ? 2 : f.epistemic === 'hypothesis' ? 3 : 9)
  const rest = data.findings.filter((f) => (f.category === 'session' || f.category === 'pattern') && !alerted.includes(f)).sort((a, b) => rank(a) - rank(b))
  return [...alerted, ...rest].filter((f): f is FindingView => Boolean(f)).slice(0, limit)
}

/**
 * On the Dashboard: a few findings, with how much they rest on and how old they are. It does not repeat the balance, the tokens
 * or the activity the dashboard already shows, and it does not fill space: with nothing to say it says why.
 */
export function IntelligenceSummary({ state, onRetry, onRefresh, refreshing }: { state: IntelligenceState; onRetry: () => void; onRefresh: () => void; refreshing: boolean }) {
  const { t } = useI18n()
  if (state.kind === 'loading')
    return (
      <Card title={t('What stands out')}>
        <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }} role="status" aria-live="polite">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('Reading the activity for patterns...')}
        </p>
      </Card>
    )
  if (state.kind === 'error')
    return (
      <Card title={t('What stands out')}>
        <div role="alert" className="space-y-2 text-sm" style={{ color: 'var(--ink-2)' }}>
          <p>{t('The analysis could not be built: {reason} The rest of the dashboard is not affected.', { reason: t(apiErrorText(state.code)) })}</p>
          <button type="button" onClick={onRetry} className="glass-inner min-h-10 rounded-full px-4 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Try again')}</button>
        </div>
      </Card>
    )
  if (state.kind !== 'ready') return null
  const { data, meta } = state
  const top = highlights(data)
  const open = data.alerts.filter((a) => a.state !== 'resolved').length
  return (
    <Card title={t('What stands out')}>
      <div className="space-y-4">
        {top.length === 0 ? (
          <EmptyNote insufficient={meta.coverage.sample === 'insufficient'}>{t('Nothing stands out in the loaded history: no patterns, sessions or unusual activity were found.')}</EmptyNote>
        ) : (
          <ul className="space-y-2">{top.map((f) => <FindingCard key={f.id} finding={f} />)}</ul>
        )}
        <CoverageNote meta={meta} onRefresh={onRefresh} refreshing={refreshing || state.refreshing} />
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {open > 0 && <Link to="/alerts" className="inline-flex min-h-10 items-center font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('{n} alerts', { n: open })}</Link>}
          {data.counts.discoveries > 0 && <Link to="/discover" className="inline-flex min-h-10 items-center font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('{n} discoveries', { n: data.counts.discoveries })}</Link>}
          <Link to="/wallets#insights" className="inline-flex min-h-10 items-center font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Everything the records suggest')}</Link>
        </p>
      </div>
    </Card>
  )
}
