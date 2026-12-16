import { ConnectKitButton } from 'connectkit'
import { useState } from 'react'
import { useSwitchChain } from 'wagmi'
import { Link } from '@/app/router'
import { shortAddress } from '@/shared/address'
import { SUPPORTED_CHAIN } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { useFormatters } from '@/features/wallets/format'
import { ActivityCard } from '@/features/wallets/Sections'
import { DisconnectedState, ErrorState, LoadingState, TestnetNote, UnsupportedNetworkState } from '@/features/wallets/StateViews'
import { failedSections } from '@/features/wallets/state'
import { useWalletOverview } from '@/features/wallets/useWalletOverview'
import { ComingSoon } from '@/ui/ComingSoon'

/** The dashboard: a short summary of the connected wallet, with a link to the full Wallets page. */
export function Dashboard() {
  const f = useFormatters()
  const t = f.t
  const { state, refresh, tokens, activity } = useWalletOverview()
  const { switchChain, isPending } = useSwitchChain()
  const [switchFailed, setSwitchFailed] = useState(false)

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
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Wallet')}</dt>
                <dd className="mono font-semibold" title={state.overview.address}>{shortAddress(state.overview.address)}</dd>
                <dd className="text-xs" style={{ color: 'var(--muted)' }}>{state.overview.chain.name}</dd>
              </div>
              <div>
                <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Native balance')}</dt>
                <dd className="font-semibold tabular-nums">
                  {state.overview.nativeBalance.status === 'ok' ? `${f.amount(state.overview.nativeBalance.data.raw, 18, 6)} ETH` : t('Unavailable')}
                </dd>
              </div>
              <div>
                <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Tokens found')}</dt>
                <dd className="font-semibold tabular-nums">
                  {state.overview.tokens.status === 'ok' ? `${tokens.items.length}${tokens.hasMore ? '+' : ''}` : t('Unavailable')}
                </dd>
              </div>
            </dl>
            {failedSections(state.overview).length > 0 && (
              <p role="status" className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>
                {t('Some data could not be loaded. Open the Wallets page for details.')}
              </p>
            )}
          </Card>

          <ActivityCard section={state.overview.activity} items={activity.items} hasMore={false} loadingMore={false} onLoadMore={() => undefined} limit={5} />

          <Link to="/wallets" className="glass-inner flex min-h-11 items-center justify-center rounded-2xl text-sm font-semibold" style={{ color: 'var(--ink)' }}>
            {t('See all wallet details')}
          </Link>
          <TestnetNote />
        </>
      )}

      <ComingSoon
        title={t('Your Web3 dashboard')}
        description={t('One screen for what you follow: balances, activity, alerts and opportunities.')}
        planned={[t('Alerts that need your attention'), t('Followed wallets and projects')]}
      />
    </section>
  )
}
