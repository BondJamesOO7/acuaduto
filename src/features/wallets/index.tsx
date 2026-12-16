import { useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { useSwitchChain } from 'wagmi'
import { useT } from '@/lib/i18n'
import { SUPPORTED_CHAIN } from '@/shared/wallet'
import { DisconnectedState, ErrorState, LoadingState, UnsupportedNetworkState } from './StateViews'
import { WalletView } from './WalletView'
import { useWalletOverview } from './useWalletOverview'

/** The Wallets page: the connected wallet's real data on Base Sepolia, in whatever state it is. */
export function Wallets() {
  const t = useT()
  const { state, refresh, refreshError, tokens, activity, moreError } = useWalletOverview()
  const { switchChain, isPending } = useSwitchChain()
  const [switchFailed, setSwitchFailed] = useState(false)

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
      {state.kind === 'ready' && <WalletView overview={state.overview} refreshing={state.refreshing} stale={state.stale} refreshError={refreshError} onRefresh={() => void refresh()} tokens={tokens} activity={activity} moreError={moreError} />}
    </section>
  )
}
