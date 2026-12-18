import { IntelligenceGate, CoverageNote, EmptyNote, EpistemicBadge, LevelBadge, OpenFinding } from '@/features/intelligence/ui'
import { KIND_LABEL, STATE_LABEL, WHY_IT_MATTERS, findingSummary, findingTitle } from '@/features/intelligence/describe'
import { useIntelligence } from '@/features/intelligence/useIntelligence'
import { formattersFor } from '@/features/wallets/format'
import { Notice } from '@/features/wallets/parts'
import { useI18n } from '@/lib/i18n'
import type { AlertView } from '@/shared/intelligence/product/types'
import type { ApiMeta, OverviewData } from '@/shared/intelligence/product/types'
import { Card } from '@/ui/Card'

export function AlertItem({ alert }: { alert: AlertView }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const resolved = alert.state === 'resolved'
  return (
    <li className="glass-inner space-y-2 rounded-2xl px-4 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: alert.state === 'new' ? 'var(--accent)' : 'var(--surface-strong)', color: alert.state === 'new' ? 'var(--on-accent, #fff)' : 'var(--ink-2)' }}>{t(STATE_LABEL[alert.state])}</span>
        <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>{t(KIND_LABEL[alert.kind])}</span>
        {!resolved && <EpistemicBadge epistemic={alert.epistemic} />}
        {!resolved && <LevelBadge level={alert.level} />}
      </div>
      <p className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{findingTitle(alert.type, t)}</p>
      {resolved ? (
        <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{t('An earlier analysis found this and the latest one does not (analysis {n}). Its details are not kept.', { n: alert.resolvedAtRevision ?? 0 })}</p>
      ) : (
        <>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}><strong>{t('What was observed')}:</strong> {findingSummary({ type: alert.type, description: '', attributes: alert.attributes }, t)}</p>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}><strong>{t('Why it matters')}:</strong> {t(WHY_IT_MATTERS[alert.kind])}</p>
          <p className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
            {t('{n} records', { n: alert.records.length })}
            {alert.observedAt ? ` · ${t('latest {time}', { time: f.time(alert.observedAt) })}` : ''}
          </p>
          {alert.limitations.length > 0 && (
            <details>
              <summary className="min-h-9 cursor-pointer py-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>{t('What this does not show')}</summary>
              <ul className="list-disc space-y-1 pl-5 text-xs" style={{ color: 'var(--ink-2)' }}>{alert.limitations.map((l) => <li key={l}>{t(l)}</li>)}</ul>
            </details>
          )}
          <OpenFinding id={alert.findingId} />
        </>
      )}
    </li>
  )
}

interface ViewProps {
  data: OverviewData
  meta: ApiMeta
  refreshing: boolean
  onRefresh: () => void
}

/** The body of the page, with no hooks, so it can be drawn from fixtures. */
export function AlertsView({ data, meta, refreshing, onRefresh }: ViewProps) {
  const { t } = useI18n()
  const active = data.alerts.filter((a) => a.state !== 'resolved')
  const resolved = data.alerts.filter((a) => a.state === 'resolved')
  return (
    <>
      <Notice>{t('Alerts come from the analysis of the loaded history and are checked when you open or refresh this page, not live. "Unusual" means different from the rest of that history. It does not mean fraud, an attack or anything malicious.')}</Notice>
      <Card title={t('Needs a look')}>
        <div className="space-y-4">
          {active.length === 0 ? <EmptyNote insufficient={data.notes.alerts === 'sample-insufficient'}>{t('No alerts: nothing unusual was found in the loaded history.')}</EmptyNote> : <ul className="space-y-3">{active.map((a) => <AlertItem key={a.id} alert={a} />)}</ul>}
          <CoverageNote meta={meta} onRefresh={onRefresh} refreshing={refreshing} />
        </div>
      </Card>
      {resolved.length > 0 && (
        <Card title={t('No longer found')} description={t('These alerts existed in an earlier analysis. They are kept only while the server holds this wallet\'s analysis, and are lost when it restarts.')}>
          <ul className="space-y-3">{resolved.map((a) => <AlertItem key={a.id} alert={a} />)}</ul>
        </Card>
      )}
    </>
  )
}

/** Findings that deserve attention, with their life cycle. Checked when the page is opened or refreshed; nothing here is live. */
export function Alerts() {
  const t = useI18n().t
  const intel = useIntelligence()
  return (
    <section aria-labelledby="alerts-title" className="space-y-4">
      <h1 id="alerts-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Alerts')}</h1>
      <IntelligenceGate state={intel.state} onRetry={() => void intel.refresh()}>
        {(ready) => <AlertsView data={ready.data} meta={ready.meta} refreshing={ready.refreshing || intel.refreshing} onRefresh={() => void intel.refresh()} />}
      </IntelligenceGate>
    </section>
  )
}
