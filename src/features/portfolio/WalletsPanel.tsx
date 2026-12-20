import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { T, useI18n } from '@/lib/i18n'
import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import type { SavedWallet } from './model'
import { shortAddress } from './format'
import { MAX_WALLETS, addWallet, networksOfFamily, removeWallet, renameWallet, setWalletNetworks, type AddResult } from './store'

const FAIL_TEXT: Record<Extract<AddResult, { ok: false }>['reason'], string> = {
  'invalid-address': T('That is not a valid address for any supported network.'),
  duplicate: T('This address is already in the list.'),
  limit: T('The list is full. Remove an address to add another.'),
  'no-network': T('Choose at least one network of this address.'),
}
const input = 'min-h-11 w-full rounded-xl border px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'
const inputStyle = { background: 'var(--inner-bg)', borderColor: 'var(--border)', color: 'var(--ink)' }

function Row({ w, selected, onSelect }: { w: SavedWallet; selected: boolean; onSelect: () => void }) {
  const { t } = useI18n()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(w.label)
  const [confirm, setConfirm] = useState(false)
  return (
    <li className="glass-inner rounded-2xl p-3">
      <div className="flex flex-wrap items-center gap-2">
        {editing ? (
          <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); renameWallet(w.id, name); setEditing(false) }}>
            <input aria-label={t('Name of this address')} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className={input} style={inputStyle} />
            <button type="submit" className="btn-primary min-h-11 rounded-full px-4 text-sm font-semibold">{t('Save')}</button>
          </form>
        ) : (
          <button type="button" onClick={onSelect} aria-pressed={selected} className="min-h-11 min-w-0 flex-1 rounded-xl px-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]" style={{ background: selected ? 'var(--surface-strong)' : 'transparent' }}>
            <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{w.label}</span>
            <span className="block truncate text-xs" style={{ color: 'var(--subtle)' }}>{shortAddress(w.address)} · {w.networks.map((k) => networkByKey(k)?.name ?? k).join(', ')}</span>
          </button>
        )}
        {!editing && (
          <>
            <button type="button" onClick={() => setEditing(true)} aria-label={t('Rename {name}', { name: w.label })} className="inline-flex size-11 items-center justify-center rounded-full hover:bg-[var(--hover)]"><Pencil className="size-4" aria-hidden="true" /></button>
            {confirm ? (
              <span className="flex items-center gap-1 text-xs">
                <button type="button" onClick={() => removeWallet(w.id)} className="min-h-11 rounded-full px-3 font-semibold" style={{ background: 'var(--danger-bg)', color: 'var(--ink)' }}>{t('Yes, remove')}</button>
                <button type="button" onClick={() => setConfirm(false)} className="min-h-11 rounded-full px-3 font-semibold hover:bg-[var(--hover)]">{t('Cancel')}</button>
              </span>
            ) : (
              <button type="button" onClick={() => setConfirm(true)} aria-label={t('Remove {name}', { name: w.label })} className="inline-flex size-11 items-center justify-center rounded-full hover:bg-[var(--hover)]"><Trash2 className="size-4" aria-hidden="true" /></button>
            )}
          </>
        )}
      </div>
      <details className="mt-1 text-xs" style={{ color: 'var(--muted)' }}>
        <summary className="inline-flex min-h-9 cursor-pointer items-center font-semibold" style={{ color: 'var(--accent)' }}>{t('Networks read for this address')}</summary>
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {networksOfFamily(w.family).map((k) => {
            const net = networkByKey(k)
            const on = w.networks.includes(k)
            return (
              <li key={k}>
                <label className="inline-flex min-h-9 items-center gap-2">
                  <input type="checkbox" checked={on} onChange={() => setWalletNetworks(w.id, on ? w.networks.filter((x) => x !== k) : [...w.networks, k])} />
                  {net?.name}{net?.environment === 'testnet' ? ` (${t('test network')})` : ''}
                </label>
              </li>
            )
          })}
        </ul>
      </details>
    </li>
  )
}

/** The followed addresses: add, name, choose networks, remove, and pick one to look at alone. Only public addresses, kept in this browser. */
export function WalletsPanel({ wallets, selected, onSelect }: { wallets: SavedWallet[]; selected: string | null; onSelect: (id: string | null) => void }) {
  const { t } = useI18n()
  const [label, setLabel] = useState('')
  const [address, setAddress] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const r = addWallet({ label, address })
    if (r.ok) {
      setLabel('')
      setAddress('')
      setError(null)
    } else setError(t(FAIL_TEXT[r.reason]))
  }
  return (
    <Card title={t('Addresses you follow')} description={t('Public addresses only. They are kept in this browser, nothing asks for a connection or a signature, and nothing is ever sent from them.')}>
      <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
        <input aria-label={t('Name (optional)')} placeholder={t('Name (optional)')} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} className={input} style={inputStyle} />
        <input aria-label={t('Public address')} placeholder={t('Public address')} value={address} onChange={(e) => setAddress(e.target.value)} spellCheck={false} autoCapitalize="off" autoComplete="off" className={input} style={inputStyle} aria-invalid={error !== null} />
        <button type="submit" disabled={address.trim() === '' || wallets.length >= MAX_WALLETS} className="btn-primary inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50"><Plus className="size-4" aria-hidden="true" />{t('Add')}</button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
      {wallets.length > 0 && (
        <ul className="mt-3 space-y-2">
          {wallets.map((w) => <Row key={w.id} w={w} selected={selected === w.id} onSelect={() => onSelect(selected === w.id ? null : w.id)} />)}
        </ul>
      )}
      {wallets.length > 1 && <p className="mt-2 text-xs" style={{ color: 'var(--subtle)' }}>{selected ? t('Showing one address. Select it again to see all of them together.') : t('Select an address to see only it.')}</p>}
    </Card>
  )
}
