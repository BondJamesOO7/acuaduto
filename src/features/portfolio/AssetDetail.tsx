import { ArrowLeft } from 'lucide-react'
import { Link, setSearchParam } from '@/app/router'
import { setLookup } from '@/features/network/selection'
import { networkByKey, SOURCES } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { classOf } from './assetClasses'
import { TOKEN_CHECK_NETWORKS } from '@/shared/networkData'
import { lineKind, PRICE_TEXT } from './Assets'
import { shortAddress, useMoney } from './format'
import type { Holding, Portfolio, SavedWallet } from './model'
import type { Snapshot } from './snapshots'
import { TokenSecurityCard } from './TokenSecurityCard'

const CLASS_TEXT = { native: 'Native asset of the network', 'wrapped-native': 'Wrapped form of the native asset', stablecoin: 'Stablecoin, by its known contract', other: 'Not classified' } as const

/** One asset in full: how much, what it is worth and where that comes from, where it sits, and what is known about it over time. */
export function AssetDetail({ holding, portfolio, wallets, snapshots, walletsKey }: { holding: Holding; portfolio: Portfolio; wallets: SavedWallet[]; snapshots: Snapshot[]; walletsKey: string }) {
  const { t, usd, price, pct, amount, time } = useMoney()
  const net = networkByKey(holding.networkKey)
  const label = new Map(wallets.map((w) => [w.id, w]))
  // The same economic asset in other layers of this network (for example staked HYPE next to HYPE on the HyperEVM).
  const related = portfolio.holdings.filter((h) => h.key !== holding.key && h.networkKey === holding.networkKey && h.symbol === holding.symbol && (h.layer !== holding.layer || h.category !== holding.category))
  const mine = snapshots.filter((s) => s.walletsKey === walletsKey && s.holdings[holding.key])
  const cls = classOf(holding.networkKey, holding.assetId)
  const checkNetwork = TOKEN_CHECK_NETWORKS.find((n) => n === holding.networkKey)
  const contract = holding.assetId === 'native' || holding.assetId.startsWith('hypercore:') ? null : holding.assetId
  return (
    <section aria-labelledby="asset-title" className="space-y-4">
      <button type="button" onClick={() => setSearchParam('asset', null)} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold" style={{ color: 'var(--accent)' }}>
        <ArrowLeft className="size-4" aria-hidden="true" /> {t('Back to the portfolio')}
      </button>
      <Card title={`${holding.symbol ?? t('Unnamed token')} · ${net?.name ?? holding.networkKey}`} description={`${lineKind(holding, t)}${holding.layer === 'hypercore' ? ' · HyperCore' : ''}`}>
        <h1 id="asset-title" className="sr-only">{holding.symbol ?? t('Unnamed token')}</h1>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Amount')}</dt><dd className="text-lg font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{amount(holding, 8)} {holding.symbol ?? ''}</dd></div>
          <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Estimated value')}</dt><dd className="text-lg font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{holding.valueUsd !== null ? usd(holding.valueUsd) : t(PRICE_TEXT[holding.priceStatus])}</dd></div>
          <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Unit price')}</dt><dd className="text-sm" style={{ color: 'var(--ink)' }}>{holding.priceUsd !== null ? `${price(holding.priceUsd)} · ${t('Source')}: ${t(SOURCES.defillama?.label ?? 'DefiLlama')}` : t(PRICE_TEXT[holding.priceStatus])}</dd></div>
          <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Share of the portfolio')}</dt><dd className="text-sm" style={{ color: 'var(--ink)' }}>{holding.valueUsd !== null && holding.counted && portfolio.totalUsd > 0 ? pct(holding.valueUsd / portfolio.totalUsd) : holding.counted ? t('Not available without a price') : t('Included in another line, so not counted again')}</dd></div>
          <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Network')}</dt><dd className="text-sm" style={{ color: 'var(--ink)' }}><Link to={`/networks/${holding.networkKey}`} className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{net?.name}</Link></dd></div>
          <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Contract')}</dt><dd className="break-all text-sm" style={{ color: 'var(--ink)' }}>{contract ? (holding.explorerUrl ? <a href={holding.explorerUrl} target="_blank" rel="noreferrer noopener" className="underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{contract}</a> : contract) : t('Not a token contract')}</dd></div>
          <div className="sm:col-span-2"><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('What it is')}</dt><dd className="text-sm" style={{ color: 'var(--ink)' }}>{t(CLASS_TEXT[cls])}. {cls === 'stablecoin' ? t('A stablecoin aims to track a currency. That does not make it safe: it can lose its peg or its issuer can fail.') : ''}</dd></div>
        </dl>
        {holding.details.validator && <p className="mt-3 text-sm" style={{ color: 'var(--ink-2)' }}>{t('Validator')}: <span className="break-all">{holding.details.validator}</span>{holding.details.lockedUntil ? ` · ${Date.parse(holding.details.lockedUntil) > Date.parse(portfolio.generatedAt) ? t('locked until {time}', { time: time(holding.details.lockedUntil) }) : t('the lock ended {time}', { time: time(holding.details.lockedUntil) })}` : ''}</p>}
        {holding.symbolFromPrice && <p className="mt-3 text-sm" style={{ color: 'var(--ink-2)' }}>{t('The chain does not give this token a symbol. The symbol shown is the one the price source uses for this contract.')}</p>}
        {holding.details.pool && <p className="mt-3 break-all text-sm" style={{ color: 'var(--ink-2)' }}>{t('Pool')}: {holding.details.pool}</p>}
      </Card>
      {checkNetwork && contract && /^0x[0-9a-fA-F]{40}$/.test(contract) && (
        <TokenSecurityCard key={holding.key} network={checkNetwork} contract={contract} />
      )}
      <Card title={t('Where it is')} description={t('The addresses that hold it, and how much each holds.')}>
        <ul className="space-y-1 text-sm">
          {holding.wallets.map((w) => {
            const sw = label.get(w.walletId)
            return <li key={w.walletId} className="flex justify-between gap-3"><span className="min-w-0 truncate" style={{ color: 'var(--ink)' }}>{sw?.label ?? ''} <span style={{ color: 'var(--subtle)' }}>{sw ? shortAddress(sw.address) : ''}</span></span><span className="tabular-nums" style={{ color: 'var(--ink-2)' }}>{amount({ raw: w.raw, decimals: holding.decimals }, 6)}</span></li>
          })}
        </ul>
      </Card>
      {related.length > 0 && (
        <Card title={t('Related positions')} description={t('The same asset in another place of this network. These are different money, not the same amount again.')}>
          <ul className="space-y-1 text-sm">
            {related.map((h) => <li key={h.key}><Link to={assetLink(h.key)} className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{lineKind(h, t)}{h.layer === 'hypercore' ? ' · HyperCore' : ''}</Link> <span style={{ color: 'var(--ink-2)' }}>{amount(h, 4)} {h.symbol} {h.valueUsd !== null ? `· ${usd(h.valueUsd)}` : ''}{h.counted ? '' : ` · ${t('Included in another line')}`}</span></li>)}
          </ul>
        </Card>
      )}
      <Card title={t('History available')} description={t('Readings of this asset kept in this browser. Transactions of the address are read on the address page, where the network has a source for them.')}>
        {mine.length === 0 ? <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No earlier reading holds this asset.')}</p> : (
          <ul className="space-y-1 text-sm">
            {mine.slice(-8).reverse().map((s) => <li key={s.at} className="flex justify-between gap-3"><span style={{ color: 'var(--ink-2)' }}>{time(s.at)}</span><span className="tabular-nums" style={{ color: 'var(--ink)' }}>{amount({ raw: s.holdings[holding.key]?.raw ?? '0', decimals: holding.decimals }, 6)}</span></li>)}
          </ul>
        )}
        {(net?.capabilities.activity.state === 'available' || net?.capabilities.activity.state === 'limited') && holding.wallets[0] && (
          <p className="mt-3 text-sm"><Link to="/wallets?view=address" onClick={() => setLookup({ network: holding.networkKey, address: wallets.find((w) => w.id === holding.wallets[0]?.walletId)?.address ?? '' })} className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Open the address page to see its transactions')}</Link></p>
        )}
      </Card>
    </section>
  )
}
function assetLink(key: string): string {
  return `/wallets?asset=${encodeURIComponent(key)}`
}
