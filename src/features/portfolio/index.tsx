import { useMemo, useState } from 'react'
import { useAccount } from 'wagmi'
import { Link, useSearchParam } from '@/app/router'
import { useI18n } from '@/lib/i18n'
import { Notice } from '@/features/wallets/parts'
import { Card } from '@/ui/Card'
import { AccessModes } from './AccessModes'
import { AssetDetail } from './AssetDetail'
import { Assets } from './Assets'
import { Changes } from './Changes'
import { Coverage } from './Coverage'
import { Distribution } from './Distribution'
import { exposureOf, forWallet } from './engine'
import { Exposure } from './Exposure'
import { History } from './History'
import { Positions } from './Positions'
import { Summary } from './Summary'
import { WalletPage } from './WalletPage'
import { WalletsPanel } from './WalletsPanel'
import { loadSettings, useSnapshots, type ChangeSettings } from './snapshots'
import { includedOf, useWallets, walletsKey } from './store'
import { usePortfolio } from './usePortfolio'
import { useReport } from './useReport'

/**
 * The first page of Wallets: the whole portfolio of the addresses you follow, across networks, before any one network or address.
 * Connecting a wallet and looking up a public address are two equal ways in. It is about those addresses only: what a whole network
 * is doing is on the Networks pages, and one address in detail is its own page.
 */
export function PortfolioHome() {
  const { t } = useI18n()
  const wallets = useWallets()
  const snapshots = useSnapshots()
  const { addresses } = useAccount()
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [settings, setSettings] = useState<ChangeSettings>(loadSettings)
  const assetKey = useSearchParam('asset')
  const walletParam = useSearchParam('wallet')
  const networkParam = useSearchParam('network')
  const { data: base, busy, refreshAll, refreshOne } = usePortfolio(wallets)
  const key = walletsKey(wallets)
  const one = selected && wallets.some((w) => w.id === selected && w.included) ? selected : null
  const view = useMemo(() => (base ? forWallet(base, one) : null), [base, one])
  const exposure = useMemo(() => (view ? exposureOf(view) : null), [view])
  const report = useReport(base, snapshots, key, settings)
  const holding = view && assetKey ? view.holdings.find((h) => h.key === assetKey) ?? base?.holdings.find((h) => h.key === assetKey) : null
  const focused = walletParam ? wallets.find((w) => w.id === walletParam) : null
  const connected = (addresses ?? []).map((a) => a.toLowerCase())
  const included = includedOf(wallets)

  if (walletParam) {
    return focused ? (
      <WalletPage key={focused.id} wallet={focused} portfolio={base} networkKey={networkParam} busy={busy} onRefresh={(k) => void refreshOne(focused.id, k)} connected={connected} />
    ) : (
      <Card title={t('Address not found')} description={t('It is not in your list. It may have been removed.')}>
        <Link to="/wallets" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Back to the whole portfolio')}</Link>
      </Card>
    )
  }

  return (
    <section aria-labelledby="wallets-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 id="wallets-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Wallets')}</h1>
        <Link to="/wallets?view=address" className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Look at one address in detail')}</Link>
      </div>

      {assetKey && base && view ? (
        holding ? <AssetDetail holding={holding} portfolio={base} wallets={wallets} snapshots={snapshots} walletsKey={key} /> : (
          <Card title={t('Asset not found')} description={t('It is not in the current reading. It may have left the addresses, or a source failed.')}>
            <Link to="/wallets" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Back to the portfolio')}</Link>
          </Card>
        )
      ) : (
        <>
          {wallets.length === 0 ? (
            <>
              <p className="max-w-2xl text-sm" style={{ color: 'var(--muted)' }}>{t('Follow public addresses to see the whole picture. Connect a wallet or look up an address: both work, and neither signs or sends anything.')}</p>
              <AccessModes />
            </>
          ) : (
            <>
              {wallets.length > 0 && included.length === 0 && <Notice>{t('Every address is left out of the portfolio. Count at least one to see the total.')}</Notice>}
              {busy.length > 0 && !base && <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>{t('Reading the addresses on their networks...')}</p>}
              {view && base && exposure && report && (
                <>
                  <Summary portfolio={view} refreshing={busy.length > 0} onRefresh={() => void refreshAll()} filtered={one !== null} />
                  <Distribution portfolio={view} wallets={one ? included.filter((w) => w.id === one) : included} />
                </>
              )}
              <WalletsPanel wallets={wallets} selected={one} onSelect={setSelected} portfolio={base} busy={busy} onRefresh={(id, k) => void refreshOne(id, k)} onRefreshAll={() => void refreshAll()} />
              <div>
                <button type="button" onClick={() => setAdding(!adding)} aria-expanded={adding} className="glass inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                  {adding ? t('Close') : t('Add an address')}
                </button>
              </div>
              {adding && <AccessModes compact />}
              {view && base && exposure && report && (
                <>
                  <History snapshots={snapshots} walletsKey={key} now={Date.parse(base.generatedAt)} />
                  <Assets holdings={view.holdings} wallets={wallets} total={view.totalUsd} />
                  <Positions portfolio={view} />
                  <Exposure portfolio={view} exposure={exposure} />
                  <Changes report={report} onSettings={setSettings} />
                  <Coverage portfolio={view} wallets={wallets} onRetry={(k, id) => void refreshOne(id, k)} />
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
