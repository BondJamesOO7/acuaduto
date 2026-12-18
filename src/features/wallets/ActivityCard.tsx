import { useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, CircleHelp, FileCode2, Loader2, Repeat2, Search, ShieldCheck, TrendingUp, XCircle, Clock3, type LucideIcon } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { shortAddress } from '@/shared/address'
import { NO_FILTERS, assetOptions, countEvents, eventsInTransaction, filterActivity, hasActiveFilters, presentTypes, type ActivityFilters } from '@/shared/activityFilter'
import { ACTIVITY_TYPES, interpretActivity, type ActivityType } from '@/shared/interpret'
import { SUPPORTED_CHAIN, type ActivityItem, type Section, type SectionError, type TxStatus } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { STATUS_LABELS, TYPE_LABELS, isMaxApproval, txExplorerUrl, useFormatters } from './format'
import { InsightLine } from '@/features/intelligence/InsightLine'
import type { ActivityInsights } from '@/features/intelligence/insights'
import { CopyButton, ExplorerLink, SectionProblem } from './parts'

const TYPE_ICONS: Record<ActivityType, LucideIcon> = {
  'transfer-received': ArrowDownLeft,
  'transfer-sent': ArrowUpRight,
  'transfer-self': Repeat2,
  approval: ShieldCheck,
  bet: TrendingUp,
  'create-market': FileCode2,
  'contract-interaction': FileCode2,
  'contract-creation': FileCode2,
  unidentified: CircleHelp,
}
const STATUS_ICONS: Record<TxStatus, LucideIcon> = { success: CheckCircle2, failed: XCircle, pending: Clock3, unknown: CircleHelp }
const STATUS_COLORS: Record<TxStatus, string> = { success: 'var(--success)', failed: 'var(--danger)', pending: 'var(--ink-2)', unknown: 'var(--subtle)' }

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--subtle)' }}>{label}</dt>
      <dd className="mt-0.5 flex items-start gap-1 break-all text-xs" style={{ color: 'var(--ink-2)' }}>{children}</dd>
    </div>
  )
}

/** One row of activity. What the indexer reported is shown as fact; what Meridian read into it says so in the details. */
export function ActivityRow({ item, sameTransaction, insights }: { item: ActivityItem; sameTransaction: number; insights?: ActivityInsights }) {
  const f = useFormatters()
  const t = f.t
  const interpretation = interpretActivity(item)
  const Icon = TYPE_ICONS[interpretation.type]
  const StatusIcon = STATUS_ICONS[item.status]
  const amount = item.asset ? f.amount(item.asset.raw, item.asset.decimals) : null
  const symbol = item.asset?.symbol ?? (item.asset?.contract ? shortAddress(item.asset.contract) : '')
  const counterparty = item.direction === 'incoming' ? item.from : item.to
  const counterpartyLabel = item.direction === 'incoming' ? t('From') : t('To')
  const title = t(TYPE_LABELS[interpretation.type])
  const link = txExplorerUrl(item)
  const when = item.timestamp ? f.time(item.timestamp) : null
  return (
    <li className="glass-inner rounded-2xl px-3 py-2.5">
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--surface-strong)', color: interpretation.type === 'transfer-received' ? 'var(--success)' : 'var(--ink-2)' }} aria-hidden="true">
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>
            {title}
            {amount ? ` · ${amount}${symbol ? ` ${symbol}` : ''}` : ''}
          </span>
          <span className="block truncate text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
            {[
              counterparty ? `${counterpartyLabel} ${shortAddress(counterparty)}` : null,
              interpretation.type === 'contract-interaction' && item.method ? item.method : null,
              when ?? (item.status === 'pending' ? t('Waiting for confirmation') : null),
              SUPPORTED_CHAIN.name,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        {item.status !== 'unknown' && (
          <span className="flex shrink-0 items-center gap-1 text-xs font-semibold" style={{ color: STATUS_COLORS[item.status] }}>
            <StatusIcon className="size-3.5" aria-hidden="true" />
            {t(STATUS_LABELS[item.status])}
          </span>
        )}
        <ExplorerLink url={link} label={t('Open the transaction in the explorer')} />
      </div>
      {insights && <InsightLine item={item} insights={insights} />}
      {sameTransaction > 1 && (
        <p className="mt-1 pl-12 text-[11px]" style={{ color: 'var(--subtle)' }}>
          {t('One of {n} events in the same transaction.', { n: sameTransaction })}
        </p>
      )}
      <details className="mt-1 pl-12">
        <summary className="min-h-9 cursor-pointer list-none py-1.5 text-xs font-semibold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]" style={{ color: 'var(--accent)' }}>
          {t('Details')}
        </summary>
        <dl className="mt-1 grid gap-2.5 pb-1 sm:grid-cols-2">
          <Detail label={t('Transaction hash')}>
            <span className="mono">{item.hash}</span>
            <CopyButton value={item.hash} label={t('Copy the transaction hash')} />
          </Detail>
          {item.blockNumber !== null && <Detail label={t('Block')}>{item.blockNumber}</Detail>}
          {when && <Detail label={t('Block time')}>{when}</Detail>}
          {item.from && <Detail label={t('From')}><span className="mono">{item.from}</span></Detail>}
          {item.to && <Detail label={t('To')}><span className="mono">{item.to}</span></Detail>}
          {item.method && <Detail label={t('Method reported by the indexer')}><span className="mono">{item.method}</span></Detail>}
          {item.logIndex !== null && <Detail label={t('Event index')}>{item.logIndex}</Detail>}
          {item.asset?.contract && <Detail label={t('Token contract')}><span className="mono">{item.asset.contract}</span></Detail>}
          {item.approval && (
            <>
              <Detail label={t('Approved spender')}><span className="mono">{item.approval.spender}</span></Detail>
              <Detail label={item.approval.kind === 'token-id' ? t('Token ID') : t('Approved amount')}>
                {item.approval.kind === 'amount' && isMaxApproval(item.approval.raw) ? t('Unlimited (maximum value)') : `${item.approval.raw}${item.approval.kind === 'amount' ? ` (${t('raw units')})` : ''}`}
              </Detail>
            </>
          )}
          {item.statusDetail && <Detail label={t('Reason reported by the indexer')}>{item.statusDetail}</Detail>}
        </dl>
        <p className="pb-1 text-[11px] leading-relaxed" style={{ color: 'var(--subtle)' }}>
          {interpretation.inferred ? t('Meridian read this as "{type}" only from the method name "{method}". The contract was not checked.', { type: title, method: interpretation.method ?? '' }) : t('Read from the data reported by the indexer.')}
          {item.statusBasis === 'event' && ` ${t('Completed is deduced from the transfer event: events are only recorded for transactions that succeeded.')}`}
        </p>
      </details>
    </li>
  )
}

const SELECT = 'glass-inner min-h-11 w-full rounded-xl px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

function Filters({ items, value, onChange }: { items: ActivityItem[]; value: ActivityFilters; onChange: (next: ActivityFilters) => void }) {
  const t = useT()
  const types = useMemo(() => ACTIVITY_TYPES.filter((type) => presentTypes(items).includes(type)), [items])
  const statuses = useMemo(() => (['success', 'failed', 'pending', 'unknown'] as const).filter((s) => items.some((i) => i.status === s)), [items])
  const assets = useMemo(() => assetOptions(items), [items])
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <label className="relative block sm:col-span-2 lg:col-span-1">
        <span className="sr-only">{t('Search activity')}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2" style={{ color: 'var(--subtle)' }} aria-hidden="true" />
        <input type="search" value={value.query} onChange={(e) => onChange({ ...value, query: e.target.value })} placeholder={t('Search type, address, token, hash or method')} className={`${SELECT} pl-9`} autoComplete="off" spellCheck={false} />
      </label>
      <label className="block">
        <span className="sr-only">{t('Filter by type')}</span>
        <select value={value.type} onChange={(e) => onChange({ ...value, type: e.target.value as ActivityFilters['type'] })} className={SELECT}>
          <option value="all">{t('All types')}</option>
          {types.map((type) => (
            <option key={type} value={type}>{t(TYPE_LABELS[type])}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="sr-only">{t('Filter by status')}</span>
        <select value={value.status} onChange={(e) => onChange({ ...value, status: e.target.value as ActivityFilters['status'] })} className={SELECT}>
          <option value="all">{t('All statuses')}</option>
          {statuses.map((s) => (
            <option key={s} value={s}>{t(STATUS_LABELS[s])}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="sr-only">{t('Filter by asset')}</span>
        <select value={value.asset} onChange={(e) => onChange({ ...value, asset: e.target.value })} className={SELECT}>
          <option value="all">{t('All assets')}</option>
          {assets.map((a) => (
            <option key={a.key} value={a.key}>{a.label}</option>
          ))}
        </select>
      </label>
    </div>
  )
}

export interface ActivityCardProps {
  section: Section<unknown>
  items: ActivityItem[]
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  /** Dashboard mode: only the latest rows, no search or filters. */
  limit?: number
  /** Start with search and filters already set (used by tests and by links from other modules). */
  initialFilters?: ActivityFilters
  /** Meridian's reading of each row (interpretation, confidence, possible sessions). Optional: the list works without it. */
  insights?: ActivityInsights
}

export function ActivityCard({ section, items, hasMore, loadingMore, onLoadMore, limit, initialFilters, insights }: ActivityCardProps) {
  const t = useT()
  const [filters, setFilters] = useState<ActivityFilters>(initialFilters ?? NO_FILTERS)
  const active = hasActiveFilters(filters)
  const matches = useMemo(() => filterActivity(items, filters, (type) => t(TYPE_LABELS[type])), [items, filters, t])
  const shown = limit ? items.slice(0, limit) : matches
  const warnings: SectionError[] = section.status === 'ok' && typeof section.data === 'object' && section.data !== null && 'warnings' in section.data ? (section.data as { warnings: SectionError[] }).warnings : []
  const counts = countEvents(items)
  const loadMoreButton = (
    <button type="button" onClick={onLoadMore} disabled={loadingMore} className="glass-inner flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>
      {loadingMore && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} {t('Load older activity')}
    </button>
  )
  return (
    <Card title={t('Recent activity')} description={limit ? undefined : t('Read from an indexer. It is not the full history of the wallet: it can be limited, incomplete or a little behind the chain.')}>
      {section.status === 'error' ? (
        <SectionProblem error={section.error} />
      ) : (
        <div className="space-y-3">
          {warnings.length > 0 && (
            <p role="status" className="rounded-xl px-3 py-2 text-sm" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
              {t('Part of the history could not be loaded, so some activity may be missing.')}
            </p>
          )}
          {!limit && items.length > 0 && <Filters items={items} value={filters} onChange={setFilters} />}
          {!limit && items.length > 0 && (
            <p className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }} aria-live="polite">
              {active ? t('{shown} of {events} loaded events match.', { shown: matches.length, events: counts.events }) : t('Loaded: {events} events from {transactions} transactions.', counts)}
              {hasMore && ` ${t('More history is available.')}`}
            </p>
          )}
          {items.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No activity found for this wallet yet.')}</p>
          ) : shown.length === 0 ? (
            <div className="space-y-2 rounded-2xl px-3 py-4 text-sm" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
              <p>{t('No loaded activity matches your search or filters.')}</p>
              {hasMore && <p className="text-xs">{t('Only the activity already loaded is searched. Load older activity to look further back.')}</p>}
              <button type="button" onClick={() => setFilters(NO_FILTERS)} className="min-h-11 rounded-full px-4 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
                {t('Clear search and filters')}
              </button>
            </div>
          ) : (
            <ul className="space-y-2">
              {shown.map((item) => (
                <ActivityRow key={item.id} item={item} sameTransaction={eventsInTransaction(items, item.hash)} insights={insights} />
              ))}
            </ul>
          )}
          {active && shown.length > 0 && (
            <button type="button" onClick={() => setFilters(NO_FILTERS)} className="min-h-11 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
              {t('Clear search and filters')}
            </button>
          )}
          {!limit && hasMore && loadMoreButton}
        </div>
      )}
    </Card>
  )
}
