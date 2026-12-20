import { useState } from 'react'
import { Card } from '@/ui/Card'
import { useMoney } from './format'
import { historyOf, type Range, type Snapshot } from './snapshots'

const RANGES: Array<{ id: Range; label: string }> = [
  { id: '24h', label: '24 h' },
  { id: '7d', label: '7 d' },
  { id: '30d', label: '30 d' },
  { id: 'max', label: 'Max' },
]

/**
 * The total over time from the readings kept in this browser, and nothing else: nothing is rebuilt backwards, and the gaps are
 * the times nobody opened the page. A point from a reading with a failed source is drawn hollow, because that total was partial.
 */
export function History({ snapshots, walletsKey, now }: { snapshots: Snapshot[]; walletsKey: string; now: number }) {
  const { t, usd, time } = useMoney()
  const [range, setRange] = useState<Range>('7d')
  const all = historyOf(snapshots, walletsKey, 'max', now)
  const pts = historyOf(snapshots, walletsKey, range, now)
  const first = pts[0]
  const last = pts[pts.length - 1]
  const W = 600
  const H = 140
  const xs = pts.map((p) => Date.parse(p.at))
  const x0 = Math.min(...xs)
  const x1 = Math.max(...xs)
  const ys = pts.map((p) => p.totalUsd)
  const lo = Math.min(...ys)
  const hi = Math.max(...ys)
  const px = (i: number) => (x1 === x0 ? W / 2 : 8 + ((xs[i] ?? 0) - x0) / (x1 - x0) * (W - 16))
  const py = (v: number) => (hi === lo ? H / 2 : H - 10 - ((v - lo) / (hi - lo)) * (H - 24))
  const delta = first && last && pts.length > 1 ? last.totalUsd - first.totalUsd : null
  const bothComplete = first?.complete === true && last?.complete === true
  return (
    <Card title={t('Total over time')} description={t('Only what was read in this browser. Nothing is reconstructed for the past, and the gaps are the times this page was not opened.')}>
      <div className="mb-2 flex flex-wrap gap-1" role="group" aria-label={t('Period')}>
        {RANGES.map((r) => (
          <button key={r.id} type="button" onClick={() => setRange(r.id)} aria-pressed={range === r.id} className="min-h-11 rounded-full px-4 text-sm font-semibold" style={{ background: range === r.id ? 'var(--accent)' : 'var(--surface-strong)', color: range === r.id ? 'var(--accent-ink)' : 'var(--ink-2)' }}>
            {r.id === 'max' ? t('Max') : r.label}
          </button>
        ))}
      </div>
      {pts.length < 2 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {all.length === 0 ? t('The history starts with the first reading. There is none yet.') : all.length === 1 ? t('The history starts with the first reading, made {time}. A second reading, at least 30 minutes later, draws the line.', { time: time(all[0]?.at ?? '') }) : t('There are not enough readings in this period to draw a line. Try a longer period.')}
        </p>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-36 w-full" role="img" aria-label={t('Total value from {from} to {to}: {a} to {b}.', { from: time(first?.at ?? ''), to: time(last?.at ?? ''), a: usd(first?.totalUsd ?? 0), b: usd(last?.totalUsd ?? 0) })} preserveAspectRatio="none">
            <polyline fill="none" stroke="var(--accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" points={pts.map((p, i) => `${px(i)},${py(p.totalUsd)}`).join(' ')} />
            {pts.map((p, i) => <circle key={p.at} cx={px(i)} cy={py(p.totalUsd)} r={4} fill={p.complete ? 'var(--accent)' : 'var(--bg)'} stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
          </svg>
          <p className="mt-1 text-sm" style={{ color: 'var(--ink-2)' }}>
            {t('Readings from {from} to {to}: {n}.', { n: pts.length, from: time(first?.at ?? ''), to: time(last?.at ?? '') })}{' '}
            {delta !== null && bothComplete ? t('Change in the period: {delta}. It mixes price moves and movements of funds; "What changed" separates them.', { delta: `${delta >= 0 ? '+' : '-'}${usd(Math.abs(delta))}` }) : t('A reading in this period had a source that failed, so its total was partial and the change is not shown.')}
          </p>
          {pts.some((p) => !p.complete) && <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Hollow points are readings with a failed source: their total was partial.')}</p>}
        </>
      )}
    </Card>
  )
}
