import { T, useI18n } from '@/lib/i18n'
import { formattersFor } from '@/features/wallets/format'
import { SOURCES } from '@/shared/networks'
import type { Metric, SeriesPoint } from '@/shared/networkStats'
import type { NetworkFamily } from '@/shared/networks'
import { formatDuration, formatValue } from './format'
import { BASIS_HELP, BASIS_TEXT, CAVEAT_TEXT, FRESHNESS_HELP, FRESHNESS_TEXT, METRIC_LABEL, definitionOf } from './texts'

const FRESH_COLOR: Record<Metric['freshness'], string> = { current: 'var(--success)', stale: 'var(--danger)', partial: 'var(--accent)', unavailable: 'var(--subtle)', 'rate-limited': 'var(--danger)' }

function Chip({ label, help, color }: { label: string; help: string; color?: string }) {
  return (
    <span title={help} className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
      {color && <span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: color }} />}
      {label}
    </span>
  )
}

/** A short run of bars, one per period. The unfinished period is drawn lighter and said so. The numbers are also listed in words below. */
function Bars({ series, id }: { series: SeriesPoint[]; id: Metric['id'] }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const max = Math.max(...series.map((p) => Number(p.value)), 1)
  const last = series[series.length - 1]
  return (
    <div className="mt-3">
      <svg viewBox={`0 0 ${series.length * 10} 40`} className="h-12 w-full" role="img" aria-label={t('Bars, one per period, from {from} to {to}. The last one is still running.', { from: f.time(series[0]?.from ?? ''), to: f.time(last?.to ?? '') })} preserveAspectRatio="none">
        {series.map((p, i) => {
          const h = Math.max(1, (Number(p.value) / max) * 38)
          return <rect key={p.from} x={i * 10 + 1} y={40 - h} width={8} height={h} rx={1} fill="var(--accent)" opacity={p.partial ? 0.35 : 0.9} />
        })}
      </svg>
      <details className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
        <summary className="inline-flex min-h-9 cursor-pointer items-center font-semibold" style={{ color: 'var(--accent)' }}>{t('Values by period')}</summary>
        <ul className="mt-1 grid gap-x-4 sm:grid-cols-2">
          {series.map((p) => (
            <li key={p.from} className="flex justify-between gap-2 tabular-nums">
              <span>{f.time(p.from).split(',')[0]}{p.partial ? ` · ${t('still running')}` : ''}</span>
              <span>{formatValue(id, p.value, lang).value}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

const PERIOD_TEXT = {
  'since-genesis': T('Since the chain began'),
  point: T('At the time of reading'),
} as const

/** One network-wide figure with what it is, where it came from, when, over which period and what it cannot say. */
export function MetricCard({ metric, family }: { metric: Metric; family: NetworkFamily }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const shown = metric.value === null ? null : formatValue(metric.id, metric.value, lang)
  const p = metric.period
  const period =
    p.kind === 'window' && p.seconds !== null
      ? t('Window of {duration}', { duration: formatDuration(p.seconds) })
      : p.kind === 'day' && p.to
        ? t('UTC day {date}', { date: f.time(p.to).split(',')[0] ?? '' })
        : p.kind === 'epoch'
          ? t('Latest finished epoch')
          : p.kind === 'since-genesis' || p.kind === 'point'
            ? t(PERIOD_TEXT[p.kind])
            : ''
  const source = SOURCES[metric.source]
  return (
    <li className="glass-inner flex flex-col rounded-2xl p-4">
      <p className="text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{t(METRIC_LABEL[metric.id])}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>
        {shown ? shown.value : '—'}
        {shown?.unit && <span className="ml-1 text-sm font-medium" style={{ color: 'var(--muted)' }}>{shown.unit}</span>}
      </p>
      <p className="mt-0.5 text-xs" style={{ color: 'var(--muted)' }}>
        {period}
        {metric.coverage.kind === 'sample' && metric.coverage.samples ? ` · ${t('{n} samples', { n: metric.coverage.samples })}` : ''}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-1.5">
        <Chip label={t(BASIS_TEXT[metric.basis])} help={t(BASIS_HELP[metric.basis])} />
        <Chip label={t(FRESHNESS_TEXT[metric.freshness])} help={t(FRESHNESS_HELP[metric.freshness])} color={FRESH_COLOR[metric.freshness]} />
      </p>
      {metric.series && metric.series.length > 1 && <Bars series={metric.series} id={metric.id} />}
      {metric.items && metric.items.length > 0 && (
        <ul className="mt-3 space-y-1 text-xs" style={{ color: 'var(--ink-2)' }}>
          {metric.items.map((it) => (
            <li key={it.name} className="flex justify-between gap-2">
              <span className="min-w-0 truncate">{it.name}</span>
              <span className="tabular-nums">{formatValue('dex-volume-24h', it.value, lang).value}</span>
            </li>
          ))}
        </ul>
      )}
      <details className="mt-2 text-xs" style={{ color: 'var(--muted)' }}>
        <summary className="inline-flex min-h-9 cursor-pointer items-center font-semibold" style={{ color: 'var(--accent)' }}>{t('What this number is')}</summary>
        <div className="mt-1 space-y-1.5">
          <p>{t(definitionOf(metric.id, family))}</p>
          <p>{t('Source')}: {source ? t(source.label) : metric.source} · {t('read')} {f.time(metric.retrievedAt)}</p>
          {metric.caveats.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4">
              {metric.caveats.map((c) => <li key={c}>{t(CAVEAT_TEXT[c])}</li>)}
            </ul>
          )}
        </div>
      </details>
    </li>
  )
}
