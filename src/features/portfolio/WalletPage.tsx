import { ArrowLeft, ExternalLink, RefreshCw } from 'lucide-react'
import { Link, setSearchParam } from '@/app/router'
import { ActivitySection, NftsSection } from '@/features/network/NativeAccount'
import { NETWORK_LOGOS } from '@/features/network/logos'
import { explorerLink, hasCapability, networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { Assets } from './Assets'
import { forWallet } from './engine'
import { useMoney } from './format'
import type { Portfolio, SavedWallet } from './model'
import { Positions } from './Positions'
import { Resources } from './Resources'
import { Coverage } from './Coverage'
import { CopyButton, ORIGIN_TEXT, originOf } from './WalletsPanel'
import { getReads, pairKey, useReads } from './reads'

/**
 * One followed address on its own: what it holds on each network it is read on, what that is worth, how each part was read and how
 * old it is, and its transactions where the network has a source for them. The network chosen on the planet stays chosen.
 */
export function WalletPage({ wallet, portfolio, networkKey, busy, onRefresh, connected }: { wallet: SavedWallet; portfolio: Portfolio | null; networkKey: string | null; busy: string[]; onRefresh: (networkKey?: string) => void; connected: string[] }) {
  const { t, usd, pct, time } = useMoney()
  useReads()
  const net = networkKey && wallet.networks.includes(networkKey) ? networkByKey(networkKey) : null
  const whole = portfolio && wallet.included ? forWallet(portfolio, wallet.id) : null
  const view = whole && net ? { ...whole, holdings: whole.holdings.filter((h) => h.networkKey === net.key), coverage: { ...whole.coverage, entries: whole.coverage.entries.filter((c) => c.networkKey === net.key) } } : whole
  const total = view ? view.holdings.filter((h) => h.counted && h.valueUsd !== null).reduce((s, h) => s + (h.valueUsd ?? 0), 0) : 0
  const loading = busy.some((b) => b.startsWith(`${wallet.id}|`) && (!net || b.endsWith(`|${net.key}`)))
  const kind = originOf(wallet, connected)
  const reads = getReads()
  const readAt = (k: string) => reads[pairKey(wallet.id, k)]?.balance.at ?? null
  const shownNets = net ? [net] : wallet.networks.flatMap((k) => networkByKey(k) ?? [])
  const slices = view ? view.holdings.filter((h) => h.counted && h.valueUsd !== null && h.valueUsd > 0).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0)).slice(0, 6) : []

  return (
    <section aria-labelledby="wallet-title" className="space-y-4">
      <nav aria-label={t('Where you are')} className="flex flex-wrap items-center gap-x-3 text-sm">
        <Link to="/wallets" className="inline-flex min-h-11 items-center gap-1 font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}><ArrowLeft className="size-4" aria-hidden="true" /> {t('Back to the whole portfolio')}</Link>
        {net && <Link to={`/networks/${net.key}`} className="inline-flex min-h-11 items-center font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Open the page of {network}', { network: net.name })}</Link>}
      </nav>

      <header className="glass rounded-3xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 id="wallet-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{wallet.label}</h1>
            <p className="mt-1 text-xs font-semibold" style={{ color: 'var(--ink-2)' }}>{t(ORIGIN_TEXT[kind])}{net ? ` · ${net.name}` : ''}</p>
            <p className="mt-2 flex items-center gap-1"><span className="break-all text-xs" style={{ color: 'var(--ink-2)' }}>{wallet.address}</span><CopyButton text={wallet.address} label={t('Copy the address of {name}', { name: wallet.label })} /></p>
          </div>
          <button type="button" onClick={() => onRefresh(net?.key)} disabled={loading} className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60">
            <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> {loading ? t('Reading...') : t('Read again')}
          </button>
        </div>
        <p className="mt-3 text-xs" style={{ color: 'var(--muted)' }}>{t('This is only this address. It is not what the network as a whole is doing: that is on the page of the network.')}</p>
        <nav aria-label={t('Networks')} className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setSearchParam('network', null)} aria-pressed={!net} className="min-h-11 rounded-full border px-4 text-sm font-semibold" style={{ borderColor: !net ? 'var(--accent)' : 'var(--border)', background: !net ? 'var(--surface-strong)' : 'transparent', color: 'var(--ink)' }}>{t('All networks')}</button>
          {wallet.networks.map((k) => {
            const n = networkByKey(k)
            return (
              <button key={k} type="button" onClick={() => setSearchParam('network', k)} aria-pressed={net?.key === k} className="inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold" style={{ borderColor: net?.key === k ? 'var(--accent)' : 'var(--border)', background: net?.key === k ? 'var(--surface-strong)' : 'transparent', color: 'var(--ink)' }}>
                <img src={NETWORK_LOGOS[k]} alt="" width={16} height={16} className="size-4" /> {n?.name ?? k}
              </button>
            )
          })}
        </nav>
      </header>

      {!wallet.included && <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{t('This address is left out of the portfolio, so it is not read automatically. Use "Read again" to read it.')}</p>}

      {view ? (
        <>
          <Card title={t('Estimated value')} description={net ? t('Only assets with a trusted price count. This is an estimate for this address on {network}, not the value of any network.', { network: net.name }) : t('Only assets with a trusted price count. This is an estimate for this address, not the value of any network.')}>
            <p className="display text-3xl font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{usd(total)}</p>
            <ul className="mt-2 space-y-1 text-xs" style={{ color: 'var(--subtle)' }}>
              {shownNets.map((n) => <li key={n.key}>{n.name}: {readAt(n.key) ? t('read {time}', { time: time(readAt(n.key) ?? '') }) : t('not read yet')}</li>)}
            </ul>
            {slices.length > 0 && (
              <ul className="mt-3 space-y-2" aria-label={t('Distribution of the assets')}>
                {slices.map((h) => (
                  <li key={h.key}>
                    <div className="flex justify-between gap-3 text-sm"><span className="truncate" style={{ color: 'var(--ink)' }}>{h.symbol ?? t('Unnamed token')} · {networkByKey(h.networkKey)?.name}</span><span className="tabular-nums" style={{ color: 'var(--ink-2)' }}>{pct((h.valueUsd ?? 0) / Math.max(total, 1e-9))} · {usd(h.valueUsd ?? 0)}</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ background: 'var(--surface-strong)' }} aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${Math.max(1, ((h.valueUsd ?? 0) / Math.max(total, 1e-9)) * 100)}%`, background: 'var(--accent)' }} /></div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Assets holdings={view.holdings} wallets={[wallet]} total={total} />
          <Positions portfolio={view} />
          <Resources reads={reads} walletId={wallet.id} networks={net ? [net.key] : wallet.networks} />
          <Coverage portfolio={view} wallets={[wallet]} onRetry={(k) => onRefresh(k)} />
        </>
      ) : loading ? (
        <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>{t('Reading the address on its networks...')}</p>
      ) : (
        <Card title={t('Nothing read yet')} description={t('Nothing has been read for this address. That says nothing about it being empty.')} />
      )}

      {shownNets.map((n) => (
        <div key={n.key} className="space-y-2">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Transactions on {network}', { network: n.name })}</h2>
          {hasCapability(n, 'activity') ? <ActivitySection net={n} address={wallet.address} /> : <p className="glass-inner rounded-2xl p-4 text-sm" style={{ color: 'var(--ink-2)' }}>{t('This network has no free source of transactions, so none are listed. That does not mean there were none.')}</p>}
          <NftsSection net={n} address={wallet.address} />
          {explorerLink(n, 'address', wallet.address) && (
            <p><a href={explorerLink(n, 'address', wallet.address) ?? undefined} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Open on {explorer}', { explorer: n.explorer.name })} <ExternalLink className="size-3.5" aria-hidden="true" /></a></p>
          )}
        </div>
      ))}
    </section>
  )
}
