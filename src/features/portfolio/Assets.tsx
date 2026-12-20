import { useMemo, useState } from 'react'
import { Link } from '@/app/router'
import { T } from '@/lib/i18n'
import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { useMoney } from './format'
import type { Holding, PriceStatus, SavedWallet } from './model'

export const POSITION_TEXT: Record<string, string> = {
  delegated: T('Delegated'),
  undelegated: T('Staking balance, not delegated'),
  'pending-withdrawal': T('Waiting to be withdrawn'),
  rewards: T('Rewards'),
}
export const PRICE_TEXT: Record<PriceStatus, string> = {
  priced: T('Priced'),
  'no-price': T('No price found'),
  'low-confidence': T('Price not trusted'),
  'price-failed': T('Price lookup failed'),
  'test-network': T('Test network: no market value'),
  'not-for-sale': T('Not priced'),
}
const SORTS = { value: T('Value'), network: T('Network'), name: T('Name') } as const
type Sort = keyof typeof SORTS
const PAGE = 12

/** What a line is, in words: where the money is and what it is doing there. */
export function lineKind(h: Holding, t: (s: string) => string): string {
  if (h.positionKind) return t(POSITION_TEXT[h.positionKind] ?? '')
  return h.layer === 'hypercore' ? t('HyperCore spot balance') : h.assetId === 'native' ? t('Native asset') : t('Token')
}

export function assetLink(key: string): string {
  return `/wallets?asset=${encodeURIComponent(key)}`
}

/** The consolidated list of assets, with the network and the addresses each one comes from. Organised by filters and sorting, and paged. */
export function Assets({ holdings, wallets, total }: { holdings: Holding[]; wallets: SavedWallet[]; total: number }) {
  const { t, usd, price, pct, amount } = useMoney()
  const [network, setNetwork] = useState('all')
  const [category, setCategory] = useState<'all' | 'liquid' | 'staking'>('all')
  const [sort, setSort] = useState<Sort>('value')
  const [query, setQuery] = useState('')
  const [all, setAll] = useState(false)
  const label = new Map(wallets.map((w) => [w.id, w.label]))
  const networks = [...new Set(holdings.map((h) => h.networkKey))]
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = holdings.filter((h) => (network === 'all' || h.networkKey === network) && (category === 'all' || h.category === category) && (!q || (h.symbol ?? '').toLowerCase().includes(q) || (h.name ?? '').toLowerCase().includes(q)))
    return list.sort((a, b) => (sort === 'value' ? (b.valueUsd ?? -1) - (a.valueUsd ?? -1) : sort === 'network' ? a.networkKey.localeCompare(b.networkKey) || (b.valueUsd ?? -1) - (a.valueUsd ?? -1) : (a.symbol ?? '').localeCompare(b.symbol ?? '')))
  }, [holdings, network, category, sort, query])
  const shown = all ? rows : rows.slice(0, PAGE)
  const sel = 'min-h-11 rounded-xl border px-3 text-sm'
  const selStyle = { background: 'var(--inner-bg)', borderColor: 'var(--border)', color: 'var(--ink)' }
  return (
    <Card title={t('Assets')} description={t('Every asset of the addresses you follow, with the network and the address it comes from. Amounts that are inside another line are marked and not counted twice.')}>
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input aria-label={t('Search an asset')} placeholder={t('Search an asset')} value={query} onChange={(e) => setQuery(e.target.value)} className={sel} style={selStyle} />
        <select aria-label={t('Network')} value={network} onChange={(e) => setNetwork(e.target.value)} className={sel} style={selStyle}>
          <option value="all">{t('All networks')}</option>
          {networks.map((k) => <option key={k} value={k}>{networkByKey(k)?.name ?? k}</option>)}
        </select>
        <select aria-label={t('Category')} value={category} onChange={(e) => setCategory(e.target.value as typeof category)} className={sel} style={selStyle}>
          <option value="all">{t('All categories')}</option>
          <option value="liquid">{t('Liquid')}</option>
          <option value="staking">{t('Staking and delegation')}</option>
        </select>
        <select aria-label={t('Sort by')} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={sel} style={selStyle}>
          {(Object.keys(SORTS) as Sort[]).map((s) => <option key={s} value={s}>{t('Sort by {field}', { field: t(SORTS[s]).toLowerCase() })}</option>)}
        </select>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{holdings.length === 0 ? t('No asset was found for these addresses on the networks read. If a source failed, see the coverage.') : t('No asset matches these filters.')}</p>
      ) : (
        <ul className="divide-y" style={{ borderColor: 'var(--border)' }}>
          {shown.map((h) => {
            const net = networkByKey(h.networkKey)
            return (
              <li key={h.key} className="py-3" style={{ borderColor: 'var(--border)' }}>
                <Link to={assetLink(h.key)} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]" aria-label={t('Details of {asset}', { asset: `${h.symbol ?? t('Unnamed token')} ${net?.name ?? ''}` })}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{h.symbol ?? t('Unnamed token')}</span>
                    <span className="block text-xs" style={{ color: 'var(--subtle)' }}>
                      {net?.name ?? h.networkKey} · {lineKind(h, t)}{h.layer === 'hypercore' ? ` · HyperCore` : ''}
                    </span>
                    <span className="block text-xs" style={{ color: 'var(--subtle)' }}>{h.wallets.map((w) => label.get(w.walletId) ?? '').join(', ')}</span>
                  </span>
                  <span className="text-right">
                    <span className="block text-sm font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{h.valueUsd !== null ? usd(h.valueUsd) : '—'}</span>
                    <span className="block text-xs tabular-nums" style={{ color: 'var(--ink-2)' }}>{amount(h, 4)}{h.priceUsd !== null ? ` · ${price(h.priceUsd)}` : ''}</span>
                    <span className="block text-xs" style={{ color: 'var(--subtle)' }}>
                      {h.valueUsd !== null && h.counted && total > 0 ? pct(h.valueUsd / total) : !h.counted ? t('Included in another line') : t(PRICE_TEXT[h.priceStatus])}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
      {rows.length > PAGE && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 min-h-11 rounded-full px-4 text-sm font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink)' }}>
          {all ? t('Show fewer') : t('Show all {n}', { n: rows.length })}
        </button>
      )}
    </Card>
  )
}
