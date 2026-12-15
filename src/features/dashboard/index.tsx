import { useT } from '@/lib/i18n'
import { useWallet } from '@/lib/wallet'
import { primaryChain } from '@/chains/registry'
import { shortAddress } from '@/lib/format'
import { Card } from '@/ui/Card'
import { ComingSoon } from '@/ui/ComingSoon'

/** The personal dashboard. For now it shows the wiring (wallet and network) and what it will become. */
export function Dashboard() {
  const t = useT()
  const wallet = useWallet()
  return (
    <div className="space-y-4">
      <Card title={t('Connection')} description={t('This is the read only wallet connection every module will build on.')}>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div className="glass-inner rounded-xl px-3 py-2">
            <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Wallet')}</dt>
            <dd className="mono font-semibold">{wallet.address ? shortAddress(wallet.address) : t('Not connected')}</dd>
          </div>
          <div className="glass-inner rounded-xl px-3 py-2">
            <dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Network')}</dt>
            <dd className="font-semibold">{wallet.chain?.label ?? (wallet.isConnected ? t('Network not supported yet') : primaryChain().label)}</dd>
          </div>
        </dl>
      </Card>
      <ComingSoon
        title={t('Your Web3 dashboard')}
        description={t('One screen for what you follow: balances, activity, alerts and opportunities.')}
        planned={[t('Balances and positions across your wallets'), t('A timeline of recent onchain activity'), t('Alerts that need your attention')]}
      />
    </div>
  )
}
