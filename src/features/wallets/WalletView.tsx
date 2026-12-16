import { ExternalLink, Loader2, RefreshCw } from 'lucide-react'
import { shortAddress } from '@/shared/address'
import { SUPPORTED_CHAIN, type ActivityItem, type TokenHolding, type WalletOverview } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { ERROR_TEXT_KEYS, useFormatters } from './format'
import { ActivityCard, BalanceCard, SOURCE_LABELS, TokensCard } from './Sections'
import { TestnetNote } from './StateViews'
import { failedSections, isPartial } from './state'

export interface WalletViewProps {
  overview: WalletOverview
  refreshing: boolean
  onRefresh: () => void
  tokens: { items: TokenHolding[]; hasMore: boolean; loading: boolean; loadMore: () => void }
  activity: { items: ActivityItem[]; hasMore: boolean; loading: boolean; loadMore: () => void }
  moreError: string | null
}

const SECTION_NAMES = { balance: 'balance', tokens: 'tokens', activity: 'activity' } as const

/** The loaded wallet: identity, balance, tokens and activity. Pure: it only draws what it is given, so it can be tested without a browser. */
export function WalletView({ overview, refreshing, onRefresh, tokens, activity, moreError }: WalletViewProps) {
  const f = useFormatters()
  const t = f.t
  const failed = failedSections(overview)
  const partial = isPartial(overview)
  const failedLabel = (key: keyof typeof SECTION_NAMES) => (key === 'balance' ? t('the balance') : key === 'tokens' ? t('the tokens') : t('the activity'))
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Wallet')}</p>
            <p className="mono truncate text-base font-semibold" style={{ color: 'var(--ink)' }} title={overview.address}>
              {shortAddress(overview.address)}
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}>
              {overview.chain.name}
              <a href={`${SUPPORTED_CHAIN.explorerUrl}/address/${overview.address}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
                {t('Open in the explorer')} <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </p>
          </div>
          <button type="button" onClick={onRefresh} disabled={refreshing} className="glass-inner flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60" style={{ color: 'var(--ink)' }}>
            {refreshing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            {refreshing ? t('Refreshing...') : t('Refresh')}
          </button>
        </div>
      </Card>

      {partial && (
        <p role="status" className="rounded-2xl px-4 py-3 text-sm" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
          {t('Some data could not be loaded: {list}. The rest is shown.', { list: failed.map(failedLabel).join(', ') })}
        </p>
      )}

      <BalanceCard section={overview.nativeBalance} />
      <TokensCard section={overview.tokens} items={tokens.items} hasMore={tokens.hasMore} loadingMore={tokens.loading} onLoadMore={tokens.loadMore} />
      <ActivityCard section={overview.activity} items={activity.items} hasMore={activity.hasMore} loadingMore={activity.loading} onLoadMore={activity.loadMore} />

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
