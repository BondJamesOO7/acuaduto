import { useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, ExternalLink, FileCode2, Loader2, Repeat2 } from 'lucide-react'
import { T, useT } from '@/lib/i18n'
import { shortAddress } from '@/shared/address'
import { SUPPORTED_CHAIN, type ActivityItem, type NativeBalance, type Section, type SectionError, type TokenHolding } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { ERROR_TEXT_KEYS, activityTitleKey, safeExplorerUrl, safeLogoUrl, useFormatters } from './format'

function SectionProblem({ error }: { error: SectionError }) {
  const t = useT()
  return (
    <p role="alert" className="rounded-xl px-3 py-2 text-sm" style={{ background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid var(--danger-border)' }}>
      {t(ERROR_TEXT_KEYS[error.code])}
    </p>
  )
}

function ExplorerLink({ url, label }: { url: string; label: string }) {
  const safe = safeExplorerUrl(url)
  if (!safe) return null
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" aria-label={label} title={label} className="inline-flex size-8 shrink-0 items-center justify-center rounded-full hover:bg-[var(--hover)]" style={{ color: 'var(--subtle)' }}>
      <ExternalLink className="size-4" />
    </a>
  )
}

export function BalanceCard({ section }: { section: Section<NativeBalance> }) {
  const f = useFormatters()
  return (
    <Card title={f.t('Native balance')}>
      {section.status === 'error' ? (
        <SectionProblem error={section.error} />
      ) : (
        <p className="display text-3xl font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>
          {f.amount(section.data.raw, 18, 6)} <span className="text-lg" style={{ color: 'var(--muted)' }}>ETH</span>
        </p>
      )}
    </Card>
  )
}

function TokenRow({ token }: { token: TokenHolding }) {
  const f = useFormatters()
  const logo = safeLogoUrl(token)
  const symbol = token.symbol ?? f.t('Unknown token')
  const amount = f.amount(token.raw, token.decimals)
  return (
    <li className="glass-inner flex items-center gap-3 rounded-2xl px-3 py-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }} aria-hidden="true">
        {logo ? <img src={logo} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-9 object-cover" /> : symbol.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{symbol}</span>
        <span className="block truncate text-xs" style={{ color: 'var(--subtle)' }}>
          {token.name ?? shortAddress(token.contract)}
          {token.flags.includes('missing-metadata') && ` · ${f.t('Incomplete token data')}`}
        </span>
      </span>
      <span className="shrink-0 text-right text-sm font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>
        {amount ?? f.t('{raw} (raw units)', { raw: token.raw.length > 14 ? `${token.raw.slice(0, 14)}...` : token.raw })}
      </span>
      <ExplorerLink url={`${SUPPORTED_CHAIN.explorerUrl}/token/${token.contract}`} label={f.t('Open the token in the explorer')} />
    </li>
  )
}

export function TokensCard({ section, items, hasMore, loadingMore, onLoadMore }: { section: Section<unknown>; items: TokenHolding[]; hasMore: boolean; loadingMore: boolean; onLoadMore: () => void }) {
  const t = useT()
  const [showSpam, setShowSpam] = useState(false)
  const normal = items.filter((i) => !i.flags.includes('possible-spam'))
  const spam = items.filter((i) => i.flags.includes('possible-spam'))
  return (
    <Card title={t('Tokens')} description={t('Found by an indexer. Token names and symbols are chosen by whoever created the token and are not verified.')}>
      {section.status === 'error' ? (
        <SectionProblem error={section.error} />
      ) : items.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No tokens found for this wallet.')}</p>
      ) : (
        <div className="space-y-3">
          <ul className="space-y-2">
            {normal.map((token) => (
              <TokenRow key={token.contract} token={token} />
            ))}
          </ul>
          {spam.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowSpam((v) => !v)} aria-expanded={showSpam} className="min-h-9 text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--ink-2)' }}>
                {showSpam ? t('Hide possible spam tokens') : t('Show {n} possible spam tokens', { n: spam.length })}
              </button>
              {showSpam && (
                <ul className="mt-2 space-y-2">
                  {spam.map((token) => (
                    <TokenRow key={token.contract} token={token} />
                  ))}
                </ul>
              )}
            </div>
          )}
          {hasMore && (
            <button type="button" onClick={onLoadMore} disabled={loadingMore} className="glass-inner flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>
              {loadingMore && <Loader2 className="size-4 animate-spin" />} {t('Load more tokens')}
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

const TITLE_ICON = { incoming: ArrowDownLeft, outgoing: ArrowUpRight, self: Repeat2, other: Repeat2 } as const

export function ActivityRow({ item }: { item: ActivityItem }) {
  const f = useFormatters()
  const Icon = item.kind === 'contract-creation' || (item.kind === 'contract-call' && !item.asset) ? FileCode2 : TITLE_ICON[item.direction]
  const counterparty = item.direction === 'incoming' ? item.from : item.direction === 'outgoing' ? item.to : null
  const amount = item.asset ? f.amount(item.asset.raw, item.asset.decimals) : null
  const symbol = item.asset?.symbol ?? ''
  const title = f.t(activityTitleKey(item))
  return (
    <li className="glass-inner flex items-center gap-3 rounded-2xl px-3 py-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--surface-strong)', color: item.direction === 'incoming' ? 'var(--success)' : 'var(--ink-2)' }} aria-hidden="true">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>
          {title}
          {item.method && item.kind === 'contract-call' ? ` (${item.method})` : ''}
          {amount ? ` · ${amount} ${symbol}`.trimEnd() : ''}
        </span>
        <span className="block truncate text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
          {counterparty ? `${item.direction === 'incoming' ? f.t('From') : f.t('To')} ${shortAddress(counterparty)} · ` : ''}
          {item.timestamp ? f.time(item.timestamp) : f.t('Pending')}
        </span>
      </span>
      {item.status === 'failed' && <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase" style={{ background: 'var(--danger-bg)', color: 'var(--danger)' }}>{f.t('Failed')}</span>}
      {item.status === 'pending' && <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase" style={{ background: 'var(--surface-strong)', color: 'var(--subtle)' }}>{f.t('Pending')}</span>}
      <ExplorerLink url={item.explorerUrl} label={f.t('Open the transaction in the explorer')} />
    </li>
  )
}

export function ActivityCard({
  section,
  items,
  hasMore,
  loadingMore,
  onLoadMore,
  limit,
}: {
  section: Section<unknown>
  items: ActivityItem[]
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  /** Show only the first rows, for the dashboard. */
  limit?: number
}) {
  const t = useT()
  const shown = limit ? items.slice(0, limit) : items
  const warnings = section.status === 'ok' && section.data && typeof section.data === 'object' && 'warnings' in section.data ? (section.data as { warnings: SectionError[] }).warnings : []
  return (
    <Card title={t('Recent activity')} description={limit ? undefined : t('History comes from an indexer. It may be incomplete or a little behind the chain.')}>
      {section.status === 'error' ? (
        <SectionProblem error={section.error} />
      ) : (
        <div className="space-y-3">
          {warnings.length > 0 && (
            <p role="status" className="rounded-xl px-3 py-2 text-sm" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
              {t('Part of the history could not be loaded, so some activity may be missing.')}
            </p>
          )}
          {shown.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No activity found for this wallet yet.')}</p>
          ) : (
            <ul className="space-y-2">
              {shown.map((item) => (
                <ActivityRow key={item.id} item={item} />
              ))}
            </ul>
          )}
          {!limit && hasMore && (
            <button type="button" onClick={onLoadMore} disabled={loadingMore} className="glass-inner flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>
              {loadingMore && <Loader2 className="size-4 animate-spin" />} {t('Load older activity')}
            </button>
          )}
        </div>
      )}
    </Card>
  )
}

export const SOURCE_LABELS = { rpc: T('RPC'), blockscout: T('Blockscout') } as const
