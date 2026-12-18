import { useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { useSwitchChain } from 'wagmi'
import { setSearchParam, useSearchParam } from '@/app/router'
import { buildInsights } from '@/features/intelligence/insights'
import { useIntelligence } from '@/features/intelligence/useIntelligence'
import { useT } from '@/lib/i18n'
import { NO_FILTERS } from '@/shared/activityFilter'
import { SUPPORTED_CHAIN } from '@/shared/wallet'
import { DisconnectedState, ErrorState, LoadingState, UnsupportedNetworkState } from './StateViews'
import { Insights } from './Insights'
import { WalletView } from './WalletView'
import { useWalletOverview } from './useWalletOverview'

/**
 * The Wallets page: the connected wallet's real data on Base Sepolia, in whatever state it is, and Meridian's reading of the
 * activity. The two load independently: the analysis can be slow or fail without touching the balance, tokens or history.
 */
export function Wallets() {
  const t = useT()
  const { state, refresh, refreshError, tokens, activity, moreError } = useWalletOverview()
  const intel = useIntelligence()
  const { switchChain, isPending } = useSwitchChain()
  const [switchFailed, setSwitchFailed] = useState(false)
  const finding = useSearchParam('finding')
  const query = useSearchParam('q')

  // One button updates both: the wallet readings first, then the analysis (which reuses the server's fresh readings).
  const refreshAll = async () => {
    await refresh()
    await intel.refresh()
  }
  const open = (id: string) => setSearchParam('finding', id)

  return (
    <section aria-labelledby="wallets-title" className="space-y-4">
      <h1 id="wallets-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>
        {t('Wallets')}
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
      {state.kind === 'ready' && intel.address && (
        <WalletView
          overview={state.overview}
          refreshing={state.refreshing || intel.refreshing}
          stale={state.stale}
          refreshError={refreshError}
          onRefresh={() => void refreshAll()}
          tokens={tokens}
          activity={activity}
          moreError={moreError}
          activityInsights={intel.state.kind === 'ready' ? buildInsights(intel.state.data, intel.state.meta, open) : undefined}
          activityFilters={query ? { ...NO_FILTERS, query } : undefined}
          insights={<Insights state={intel.state} address={intel.address} findingId={finding} onClose={() => setSearchParam('finding', null)} onRetry={() => void intel.refresh()} onRefresh={() => void refreshAll()} refreshing={intel.refreshing} />}
        />
      )}
    </section>
  )
}
