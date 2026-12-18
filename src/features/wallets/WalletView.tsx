import { ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { shortAddress } from '@/shared/address'
import { SUPPORTED_CHAIN, type ActivityItem, type ErrorCode, type TokenHolding, type WalletOverview } from '@/shared/wallet'
import type { ReactNode } from 'react'
import type { ActivityInsights } from '@/features/intelligence/insights'
import type { ActivityFilters } from '@/shared/activityFilter'
import { Card } from '@/ui/Card'
import { ActivityCard } from './ActivityCard'
import { ERROR_TEXT_KEYS, useFormatters } from './format'
import { Notice } from './parts'
import { BalanceCard, SOURCE_LABELS } from './Sections'
import { TestnetNote } from './StateViews'
import { failedSections, isPartial, staleSections } from './state'
import { TokensCard } from './TokensCard'

export interface WalletViewProps {
  overview: WalletOverview
  refreshing: boolean
  /** The last automatic update failed: what is shown may be out of date. */
  stale?: boolean
  /** The error of the last manual refresh, if it failed. */
  refreshError?: ErrorCode | null
  onRefresh: () => void
  tokens: { items: TokenHolding[]; hasMore: boolean; loading: boolean; loadMore: () => void }
  activity: { items: ActivityItem[]; hasMore: boolean; loading: boolean; loadMore: () => void }
  moreError: string | null
  /** Meridian's analysis of the activity, drawn between the tokens and the history. Optional: the page works without it. */
  insights?: ReactNode
  /** What the activity rows show about each record. */
  activityInsights?: ActivityInsights
  /** A search to start the activity list with (a link from another module). */
  activityFilters?: ActivityFilters
}

/** Sections named for a sentence. */
export function useSectionNames() {
  const { t } = useFormatters()
  return (key: 'balance' | 'tokens' | 'activity') => (key === 'balance' ? t('the balance') : key === 'tokens' ? t('the tokens') : t('the activity'))
}

/** The notices about the freshness and completeness of the data on screen. Shared by the Wallets page and the Dashboard. */
export function DataNotices({ overview, stale, refreshError }: { overview: WalletOverview; stale?: boolean; refreshError?: ErrorCode | null }) {
  const f = useFormatters()
  const name = useSectionNames()
  const failed = failedSections(overview)
  const old = staleSections(overview)
  return (
    <>
      {(stale || refreshError) && (
        <Notice tone="warning">
          {f.t('The data could not be updated, so what you see may be out of date.')} {refreshError ? f.t(ERROR_TEXT_KEYS[refreshError]) : ''}
        </Notice>
      )}
      {old.length > 0 && (
        <Notice tone="warning">
          {f.t('Showing the last successful reading of {list}. The latest update failed, so it may be out of date.', { list: old.map(name).join(', ') })}
        </Notice>
      )}
      {isPartial(overview) && <Notice>{f.t('Some data could not be loaded: {list}. The rest is shown.', { list: failed.map(name).join(', ') })}</Notice>}
    </>
  )
}

/** The loaded wallet: identity, balance, tokens and activity. Pure: it only draws what it is given, so it can be tested without a browser. */
export function WalletView({ overview, refreshing, stale, refreshError, onRefresh, tokens, activity, moreError, insights, activityInsights, activityFilters }: WalletViewProps) {
  const f = useFormatters()
  const t = f.t
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Wallet')}</p>
            <p className="mono truncate text-base font-semibold" style={{ color: 'var(--ink)' }} title={overview.address}>
              {shortAddress(overview.address)}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs" style={{ color: 'var(--muted)' }}>
              {overview.chain.name}
              <a href={`${SUPPORTED_CHAIN.explorerUrl}/address/${overview.address}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
                {t('Open in the explorer')} <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </p>
          </div>
          <button type="button" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing} className="glass-inner flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60" style={{ color: 'var(--ink)' }}>
            {refreshing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
            {refreshing ? t('Refreshing...') : t('Refresh')}
          </button>
        </div>
      </Card>

      <DataNotices overview={overview} stale={stale} refreshError={refreshError} />

      <BalanceCard section={overview.nativeBalance} />
      <TokensCard section={overview.tokens} items={tokens.items} hasMore={tokens.hasMore} loadingMore={tokens.loading} onLoadMore={tokens.loadMore} />
      {/* Keyed by wallet so search and filters never carry over to another wallet. */}
      {insights}
      <div id="activity" className="scroll-mt-4">
        <ActivityCard key={`${overview.address}:${activityFilters?.query ?? ''}`} initialFilters={activityFilters} insights={activityInsights} section={overview.activity} items={activity.items} hasMore={activity.hasMore} loadingMore={activity.loading} onLoadMore={activity.loadMore} />
      </div>

      {moreError && (
        <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>
          {t(ERROR_TEXT_KEYS[moreError as keyof typeof ERROR_TEXT_KEYS] ?? ERROR_TEXT_KEYS.unknown)}
        </p>
      )}

      <div className="space-y-1.5">
        <TestnetNote />
        <p className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
          {t('Updated {time}.', { time: f.time(overview.generatedAt) })} {t('Balance: {source}.', { source: t(SOURCE_LABELS.rpc) })} {t('Tokens and activity: {source}.', { source: t(SOURCE_LABELS.blockscout) })}
        </p>
      </div>
    </div>
  )
}
