import { useState } from 'react'
import { Check, Copy, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { useAccount } from 'wagmi'
import { Link } from '@/app/router'
import { T, useI18n } from '@/lib/i18n'
import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { forWallet } from './engine'
import { useMoney } from './format'
import type { CoverageEntry, Portfolio, SavedWallet } from './model'
import { networksOfFamily, removeWallet, renameWallet, setIncluded, setWalletNetworks } from './store'

const input = 'min-h-11 w-full rounded-xl border px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'
const inputStyle = { background: 'var(--inner-bg)', borderColor: 'var(--border)', color: 'var(--ink)' }
const ICON = 'inline-flex size-11 items-center justify-center rounded-full hover:bg-[var(--hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

export const ORIGIN_TEXT = { connected: T('Connected now'), 'was-connected': T('Was connected'), manual: T('Public address'), paused: T('Not in the total') } as const
export type OriginKind = keyof typeof ORIGIN_TEXT

/** Where an address comes from and what state it is in, told apart on screen: connected now, once connected, typed in, or left out. */
export function originOf(w: SavedWallet, connected: string[]): OriginKind {
  if (!w.included) return 'paused'
  if (connected.includes(w.address)) return 'connected'
  return w.origin === 'connected' ? 'was-connected' : 'manual'
}

const BADGE_COLOR: Record<OriginKind, string> = { connected: 'var(--success)', 'was-connected': 'var(--subtle)', manual: 'var(--accent)', paused: 'var(--danger)' }

export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      aria-label={label}
      className={ICON}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true)
          window.setTimeout(() => setDone(false), 1500)
        }, () => undefined)
      }}
    >
      {done ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      <span className="sr-only" role="status">{done ? t('Copied') : ''}</span>
    </button>
  )
}

function NetworkChip({ w, k, entry, loading, onRetry }: { w: SavedWallet; k: string; entry: CoverageEntry | undefined; loading: boolean; onRetry: () => void }) {
  const { t } = useI18n()
  const net = networkByKey(k)
  const bad = entry && entry.problems.length > 0
  const state = loading ? t('Reading') : !entry ? t('Not read yet') : bad ? t('Problem') : t('Read')
  return (
    <li className="inline-flex items-center gap-1 rounded-full border py-0.5 pl-1 pr-1 text-xs" style={{ borderColor: bad ? 'var(--danger)' : 'var(--border)', color: 'var(--ink)' }}>
      <Link to={`/wallets?wallet=${encodeURIComponent(w.id)}&network=${k}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 hover:bg-[var(--hover)]" aria-label={t('Open {network} for {name}', { network: net?.name ?? k, name: w.label })}>
        <span aria-hidden="true" className="size-2 rounded-full" style={{ background: net?.color }} />
        {net?.name ?? k}
        <span style={{ color: bad ? 'var(--danger)' : 'var(--subtle)' }}>· {state}</span>
      </Link>
      {bad && !loading && <button type="button" onClick={onRetry} aria-label={t('Try again: {network}', { network: net?.name ?? k })} className="inline-flex size-9 items-center justify-center rounded-full hover:bg-[var(--hover)]"><RefreshCw className="size-3.5" aria-hidden="true" /></button>}
    </li>
  )
}

function Row({ w, selected, onSelect, portfolio, busy, onRefresh, connected }: { w: SavedWallet; selected: boolean; onSelect: () => void; portfolio: Portfolio | null; busy: string[]; onRefresh: (networkKey?: string) => void; connected: string[] }) {
  const { t, usd, pct } = useMoney()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(w.label)
  const [confirm, setConfirm] = useState(false)
  const kind = originOf(w, connected)
  const mine = portfolio && w.included ? forWallet(portfolio, w.id) : null
  const loading = busy.some((b) => b.startsWith(`${w.id}|`))
  return (
    <li className="glass-inner rounded-2xl p-3" style={{ opacity: w.included ? 1 : 0.8 }}>
      <div className="flex flex-wrap items-center gap-2">
        {editing ? (
          <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); renameWallet(w.id, name); setEditing(false) }}>
            <input aria-label={t('Name of this address')} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className={input} style={inputStyle} />
            <button type="submit" className="btn-primary min-h-11 rounded-full px-4 text-sm font-semibold">{t('Save')}</button>
          </form>
        ) : (
          <button type="button" onClick={onSelect} aria-pressed={selected} className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center gap-2 rounded-xl px-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]" style={{ background: selected ? 'var(--surface-strong)' : 'transparent' }}>
            <span className="truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{w.label}</span>
            <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
              <span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: BADGE_COLOR[kind] }} />
              {t(ORIGIN_TEXT[kind])}
            </span>
          </button>
        )}
        {!editing && (
          <>
            {mine && <span className="text-right text-sm tabular-nums" style={{ color: 'var(--ink)' }}>{usd(mine.totalUsd)}{portfolio && portfolio.totalUsd > 0 && <span className="block text-xs" style={{ color: 'var(--subtle)' }}>{pct(mine.totalUsd / portfolio.totalUsd)}</span>}</span>}
            <button type="button" onClick={() => onRefresh()} disabled={loading} aria-label={t('Read {name} again', { name: w.label })} className={`${ICON} disabled:opacity-50`}><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /></button>
            <button type="button" onClick={() => setEditing(true)} aria-label={t('Rename {name}', { name: w.label })} className={ICON}><Pencil className="size-4" aria-hidden="true" /></button>
            {confirm ? (
              <span className="flex items-center gap-1 text-xs">
                <button type="button" onClick={() => removeWallet(w.id)} className="min-h-11 rounded-full px-3 font-semibold" style={{ background: 'var(--danger-bg)', color: 'var(--ink)' }}>{t('Yes, remove')}</button>
                <button type="button" onClick={() => setConfirm(false)} className="min-h-11 rounded-full px-3 font-semibold hover:bg-[var(--hover)]">{t('Cancel')}</button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirm(true)} aria-label={t('Remove {name}', { name: w.label })} className={ICON}><Trash2 className="size-4" aria-hidden="true" /></button>
            )}
          </>
        )}
      </div>
      <div className="mt-1 flex items-center gap-1">
        <span className="min-w-0 flex-1 break-all text-xs" style={{ color: 'var(--ink-2)' }}>{w.address}</span>
        <CopyButton text={w.address} label={t('Copy the address of {name}', { name: w.label })} />
      </div>
      <ul className="mt-1 flex flex-wrap gap-1.5">
        {w.networks.map((k) => <NetworkChip key={k} w={w} k={k} entry={portfolio?.coverage.entries.find((c) => c.walletId === w.id && c.networkKey === k)} loading={busy.includes(`${w.id}|${k}`)} onRetry={() => onRefresh(k)} />)}
      </ul>
      <div className="mt-1 flex flex-wrap items-center gap-x-4">
        <label className="inline-flex min-h-11 items-center gap-2 text-xs" style={{ color: 'var(--ink-2)' }}>
          <input type="checkbox" className="size-5" checked={w.included} onChange={(e) => setIncluded(w.id, e.target.checked)} />
          {t('Count in the portfolio')}
        </label>
        <Link to={`/wallets?wallet=${encodeURIComponent(w.id)}`} className="inline-flex min-h-11 items-center text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Open details')}</Link>
        <details className="text-xs" style={{ color: 'var(--muted)' }}>
          <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold" style={{ color: 'var(--accent)' }}>{t('Networks read for this address')}</summary>
          <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1">
            {networksOfFamily(w.family).map((k) => {
              const net = networkByKey(k)
              const on = w.networks.includes(k)
              return (
                <li key={k}>
                  <label className="inline-flex min-h-9 items-center gap-2">
                    <input type="checkbox" className="size-5" checked={on} disabled={on && w.networks.length === 1} onChange={() => setWalletNetworks(w.id, on ? w.networks.filter((x) => x !== k) : [...w.networks, k])} />
                    {net?.name}{net?.environment === 'testnet' ? ` (${t('test network')})` : ''}
                  </label>
                </li>
              )
            })}
          </ul>
        </details>
      </div>
    </li>
  )
}

/** The followed addresses: where each comes from, its networks and how each was read, its share, and the actions on it. */
export function WalletsPanel({ wallets, selected, onSelect, portfolio, busy, onRefresh, onRefreshAll }: { wallets: SavedWallet[]; selected: string | null; onSelect: (id: string | null) => void; portfolio: Portfolio | null; busy: string[]; onRefresh: (walletId: string, networkKey?: string) => void; onRefreshAll: () => void }) {
  const { t, time } = useMoney()
  const { addresses } = useAccount()
  const connected = (addresses ?? []).map((a) => a.toLowerCase())
  return (
    <Card title={t('Addresses you follow')} description={t('Public addresses only. They are kept in this browser, nothing asks for a connection or a signature, and nothing is ever sent from them.')}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" style={{ color: 'var(--subtle)' }}>{portfolio ? t('Last reading: {time}.', { time: time(portfolio.generatedAt) }) : t('Not read yet.')} {wallets.length > 1 ? (selected ? t('Showing one address. Select it again to see all of them together.') : t('Select an address to see only it.')) : ''}</p>
        <button type="button" onClick={onRefreshAll} disabled={busy.length > 0} className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60">
          <RefreshCw className={`size-4 ${busy.length > 0 ? 'animate-spin' : ''}`} aria-hidden="true" /> {busy.length > 0 ? t('Reading...') : t('Read all again')}
        </button>
      </div>
      <ul className="space-y-2">
        {wallets.map((w) => <Row key={w.id} w={w} selected={selected === w.id} onSelect={() => onSelect(selected === w.id ? null : w.id)} portfolio={portfolio} busy={busy} onRefresh={(k) => onRefresh(w.id, k)} connected={connected} />)}
      </ul>
    </Card>
  )
}
