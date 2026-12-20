import { useMemo, useState } from 'react'
import { Link, useSearchParam } from '@/app/router'
import { useI18n } from '@/lib/i18n'
import { Card } from '@/ui/Card'
import { Notice } from '@/features/wallets/parts'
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
import { WalletsPanel } from './WalletsPanel'
import { loadSettings, useSnapshots, type ChangeSettings } from './snapshots'
import { useWallets, walletsKey } from './store'
import { usePortfolio } from './usePortfolio'
import { useReport } from './useReport'

/**
 * The first page of Wallets: the whole portfolio of the addresses you follow, across networks, before any one network or address.
 * It is about those addresses only. What a whole network is doing is on the Networks pages, and the single-address view (history,
 * findings) is one link away.
 */
export function PortfolioHome() {
  const { t } = useI18n()
  const wallets = useWallets()
  const snapshots = useSnapshots()
  const [selected, setSelected] = useState<string | null>(null)
  const [settings, setSettings] = useState<ChangeSettings>(loadSettings)
  const assetKey = useSearchParam('asset')
  const query = usePortfolio(wallets)
  const key = walletsKey(wallets)
  const base = query.data ?? null
  const one = selected && wallets.some((w) => w.id === selected) ? selected : null
  const view = useMemo(() => (base ? forWallet(base, one) : null), [base, one])
  const exposure = useMemo(() => (view ? exposureOf(view) : null), [view])
  const report = useReport(base, snapshots, key, settings)
  const holding = view && assetKey ? view.holdings.find((h) => h.key === assetKey) ?? base?.holdings.find((h) => h.key === assetKey) : null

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
          {wallets.length === 0 && (
            <Card title={t('Follow public addresses to see the whole picture')} description={t('Add one or more addresses. Meridian reads them on every network that supports them and puts the result together here. You do not connect a wallet and nothing is signed.')} />
          )}
          {(wallets.length === 0 || !view) && <WalletsPanel wallets={wallets} selected={one} onSelect={setSelected} />}
          {wallets.length > 0 && query.isPending && <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>{t('Reading the addresses on their networks...')}</p>}
          {query.isError && <Notice>{t('The portfolio could not be put together right now. Nothing here says the addresses are empty.')}</Notice>}
          {view && base && exposure && report && (
            <>
              <Summary portfolio={view} refreshing={query.isFetching} onRefresh={() => void query.refetch()} filtered={one !== null} />
              <Distribution portfolio={view} wallets={one ? wallets.filter((w) => w.id === one) : wallets} />
              <WalletsPanel wallets={wallets} selected={one} onSelect={setSelected} />
              <History snapshots={snapshots} walletsKey={key} now={Date.parse(base.generatedAt)} />
              <Assets holdings={view.holdings} wallets={wallets} total={view.totalUsd} />
              <Positions portfolio={view} />
              <Exposure portfolio={view} exposure={exposure} />
              <Changes report={report} onSettings={setSettings} />
              <Coverage portfolio={view} wallets={wallets} />
            </>
          )}
        </>
      )}
    </section>
  )
}
