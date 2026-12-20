import { useState } from 'react'
import { T } from '@/lib/i18n'
import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { useMoney } from './format'
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type Change, type ChangeKind, type ChangeReport, type ChangeSettings } from './snapshots'

const KIND_TEXT: Record<ChangeKind, string> = {
  'new-asset': T('New asset found'),
  'balance-up': T('Balance went up'),
  'balance-down': T('Balance went down'),
  'asset-gone': T('No longer held'),
  'lookup-failed': T('Not found: the source failed'),
  'staking-change': T('Staking position changed'),
}

function Line({ c }: { c: Change }) {
  const { t, usd, quantity } = useMoney()
  return (
    <li className="flex flex-wrap justify-between gap-x-3 text-sm">
      <span style={{ color: 'var(--ink)' }}>{t(KIND_TEXT[c.kind])}: {c.symbol ?? t('Unnamed token')} · {networkByKey(c.networkKey)?.name}</span>
      <span className="tabular-nums" style={{ color: 'var(--ink-2)' }}>
        {c.before !== null && c.after !== null ? `${quantity(c.before)} → ${quantity(c.after)}` : c.after !== null ? quantity(c.after) : c.before !== null ? quantity(c.before) : ''}
        {c.quantityUsd !== null ? ` · ${c.quantityUsd >= 0 ? '+' : '-'}${usd(Math.abs(c.quantityUsd))}` : ''}
      </span>
    </li>
  )
}

/** What changed since the previous reading, kept apart: real movements, price moves, and what could not be told. */
export function Changes({ report, onSettings }: { report: ChangeReport; onSettings: (s: ChangeSettings) => void }) {
  const { t, usd, time } = useMoney()
  const [settings, setSettings] = useState<ChangeSettings>(loadSettings)
  const update = (next: ChangeSettings) => {
    setSettings(next)
    saveSettings(next)
    onSettings(next)
  }
  const e = report.explanation
  const field = 'min-h-11 w-28 rounded-xl border px-3 text-sm'
  const style = { background: 'var(--inner-bg)', borderColor: 'var(--border)', color: 'var(--ink)' }
  return (
    <Card title={t('What changed')} description={t('Compared with the previous reading in this browser. A movement is reported only when the places involved were read completely both times.')}>
      {!report.comparable ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{report.reason === 'no-earlier' ? t('There is no earlier reading to compare with yet.') : t('The addresses or networks changed since the previous reading, so the two are not comparable.')}</p>
      ) : (
        <>
          <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{t('From {from} to {to}.', { from: time(report.from ?? ''), to: time(report.to) })}</p>
          <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>{t('Total moved by')}</dt><dd className="tabular-nums font-semibold" style={{ color: 'var(--ink)' }}>{e.totalDelta >= 0 ? '+' : '-'}{usd(Math.abs(e.totalDelta))}</dd></div>
            <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>{t('From quantities (funds in or out)')}</dt><dd className="tabular-nums" style={{ color: 'var(--ink-2)' }}>{e.quantity + e.appeared + e.left >= 0 ? '+' : '-'}{usd(Math.abs(e.quantity + e.appeared + e.left))}</dd></div>
            <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>{t('From price moves')}</dt><dd className="tabular-nums" style={{ color: 'var(--ink-2)' }}>{e.price >= 0 ? '+' : '-'}{usd(Math.abs(e.price))}</dd></div>
            <div className="flex justify-between"><dt style={{ color: 'var(--subtle)' }}>{t('Not explained')}</dt><dd className="tabular-nums" style={{ color: 'var(--ink-2)' }}>{e.unexplained >= 0 ? '+' : '-'}{usd(Math.abs(e.unexplained))}</dd></div>
          </dl>
          {report.changes.length === 0 ? <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>{t('No movement above your limits was found.')}</p> : <ul className="mt-3 space-y-1">{report.changes.map((c) => <Line key={`${c.kind}${c.key}`} c={c} />)}</ul>}
          {report.uncertain.length > 0 && (
            <div className="mt-3">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Could not be told')}</h3>
              <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('A source failed or was partial in one of the readings, so these may not be real movements. They raise no notice.')}</p>
              <ul className="mt-1 space-y-1">{report.uncertain.map((c) => <Line key={`${c.kind}${c.key}`} c={c} />)}</ul>
            </div>
          )}
          {report.belowThreshold > 0 && <p className="mt-2 text-xs" style={{ color: 'var(--subtle)' }}>{t('Changes below your limits, not listed: {n}.', { n: report.belowThreshold })}</p>}
        </>
      )}
      <fieldset className="mt-4 flex flex-wrap items-end gap-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
        <legend className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('What is worth a notice')}</legend>
        <label className="text-xs" style={{ color: 'var(--ink-2)' }}>{t('At least this share of the line (%)')}<input type="number" min={0} max={100} step={0.5} value={settings.minPercent} onChange={(ev) => update({ ...settings, minPercent: Math.max(0, Math.min(100, Number(ev.target.value) || 0)) })} className={`${field} mt-1 block`} style={style} /></label>
        <label className="text-xs" style={{ color: 'var(--ink-2)' }}>{t('At least this many dollars')}<input type="number" min={0} step={1} value={settings.minUsd} onChange={(ev) => update({ ...settings, minUsd: Math.max(0, Number(ev.target.value) || 0) })} className={`${field} mt-1 block`} style={style} /></label>
        <button type="button" onClick={() => update(DEFAULT_SETTINGS)} className="min-h-11 rounded-full px-4 text-sm font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink)' }}>{t('Default limits')}</button>
      </fieldset>
    </Card>
  )
}
