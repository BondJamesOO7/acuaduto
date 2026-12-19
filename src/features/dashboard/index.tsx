import { ConnectKitButton } from 'connectkit'
import { Loader2, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useSwitchChain } from 'wagmi'
import { Link } from '@/app/router'
import { IntelligenceSummary } from '@/features/intelligence/Summary'
import { useSelection } from '@/features/network/selection'
import { useIntelligence } from '@/features/intelligence/useIntelligence'
import { ActivityCard } from '@/features/wallets/ActivityCard'
import { useFormatters } from '@/features/wallets/format'
import { DataNotices } from '@/features/wallets/WalletView'
import { SectionProblem } from '@/features/wallets/parts'
import { DisconnectedState, ErrorState, LoadingState, TestnetNote, UnsupportedNetworkState } from '@/features/wallets/StateViews'
import { useWalletOverview } from '@/features/wallets/useWalletOverview'
import { shortAddress } from '@/shared/address'
import { SUPPORTED_CHAIN } from '@/shared/wallet'
import { Card } from '@/ui/Card'

/**
 * The dashboard: a short summary of the connected wallet, built from the same reading as the Wallets page (one query, so the
 * numbers cannot differ), with links to the full detail and the full history.
 */
export function Dashboard() {
  const f = useFormatters()
  const t = f.t
  const { state, refresh, refreshError, tokens, activity } = useWalletOverview()
  const intel = useIntelligence()
  const selection = useSelection()
  const { switchChain, isPending } = useSwitchChain()
  const [switchFailed, setSwitchFailed] = useState(false)
  // One button updates the wallet readings and then the analysis (which reuses the server's fresh readings).
  const refreshBoth = async () => {
    await refresh()
    await intel.refresh()
  }

  return (
    <section aria-labelledby="dashboard-title" className="space-y-4">
      <h1 id="dashboard-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>
        {t('Dashboard')}
      </h1>

      {state.kind === 'disconnected' && (
        <DisconnectedState>
          <ConnectKitButton />
        </DisconnectedState>
      )}
      {state.kind === 'unsupported-network' && (
        <UnsupportedNetworkState chainId={state.chainId} switching={isPending} failed={switchFailed} onSwitch={() => switchChain({ chainId: SUPPORTED_CHAIN.id }, { onError: () => setSwitchFailed(true), onSuccess: () => setSwitchFailed(false) })} />
      )}
      {state.kind === 'loading' && <LoadingState />}
      {state.kind === 'error' && <ErrorState code={state.code} onRetry={() => void refresh()} />}

      {state.kind === 'ready' && (
        <>
          <Card>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{selection.source === 'lookup' ? t('Selected address') : t('Your wallet')}</p>
              <button type="button" onClick={() => void refreshBoth()} disabled={state.refreshing || intel.refreshing} aria-busy={state.refreshing || intel.refreshing} className="glass-inner flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60" style={{ color: 'var(--ink)' }}>
                {state.refreshing || intel.refreshing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
                {state.refreshing || intel.refreshing ? t('Refreshing...') : t('Refresh')}
              </button>
            </div>
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Wallet')}</dt>
                <dd className="mono font-semibold" title={state.overview.address}>{shortAddress(state.overview.address)}</dd>
                <dd className="text-xs" style={{ color: 'var(--muted)' }}>{state.overview.chain.name}</dd>
              </div>
              <div>
                <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Native balance')}</dt>
                <dd className="font-semibold tabular-nums" title={state.overview.nativeBalance.status === 'ok' ? `${state.overview.nativeBalance.data.formatted} ETH` : undefined}>
                  {state.overview.nativeBalance.status === 'ok' ? `${f.amount(state.overview.nativeBalance.data.raw, 18, 6)} ETH` : t('Unavailable')}
                </dd>
              </div>
              <div>
                <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Tokens found')}</dt>
                <dd className="font-semibold tabular-nums">{state.overview.tokens.status === 'ok' ? `${tokens.items.length}${tokens.hasMore ? '+' : ''}` : t('Unavailable')}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs" style={{ color: 'var(--subtle)' }}>
              <Link to="/wallets" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('See all wallet details')}</Link>
            </p>
          </Card>

          <DataNotices overview={state.overview} stale={state.stale} refreshError={refreshError} />

          <IntelligenceSummary state={intel.state} onRetry={() => void intel.refresh()} onRefresh={() => void intel.refresh()} refreshing={intel.refreshing} />

          {state.overview.activity.status === 'error' ? (
            <Card title={t('Recent activity')}>
              <SectionProblem error={state.overview.activity.error} />
            </Card>
          ) : (
            <ActivityCard key={state.overview.address} section={state.overview.activity} items={activity.items} hasMore={false} loadingMore={false} onLoadMore={() => undefined} limit={5} />
          )}
          <Link to="/wallets#activity" className="glass-inner flex min-h-11 items-center justify-center rounded-2xl text-sm font-semibold" style={{ color: 'var(--ink)' }}>
            {t('View full activity history')}
          </Link>
          <TestnetNote />
        </>
      )}

      <Card title={t('Not available yet')}>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('Following several wallets and projects is not available yet. Meridian analyses the wallet you connect.')}</p>
      </Card>
    </section>
  )
}
