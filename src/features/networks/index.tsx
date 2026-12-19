import { ChevronLeft, Search } from 'lucide-react'
import { Link, navigate, usePath } from '@/app/router'
import { NETWORK_LOGOS } from '@/features/network/logos'
import { requestLookup } from '@/features/network/selection'
import { ENV_TEXT, FAMILY_TEXT, StateBadge } from '@/features/network/ui'
import { formattersFor } from '@/features/wallets/format'
import { Notice } from '@/features/wallets/parts'
import { T, useI18n } from '@/lib/i18n'
import { NETWORKS, SOURCES, networkByKey, type NetworkDef } from '@/shared/networks'
import { ALWAYS_UNAVAILABLE, NETWORK_METRICS, type Metric, type NetworkStatsResponse, type UnavailableMetric } from '@/shared/networkStats'
import { Card } from '@/ui/Card'
import { MetricCard } from './MetricCard'
import { ARCH_TEXT, FRESHNESS_TEXT, METRIC_LABEL, SCOPE_ADDRESS, SCOPE_NETWORK, UNAVAILABLE_TEXT } from './texts'
import { useNetworkStats } from './useNetworkStats'

const GROUPS: Array<{ id: string; title: string; keys: string[] }> = [
  { id: 'evm', title: T('EVM family'), keys: ['base', 'ethereum', 'avalanche', 'bnb', 'hyperevm'] },
  { id: 'own', title: T('Own architectures'), keys: ['solana', 'sui', 'cardano'] },
  { id: 'test', title: T('Test networks'), keys: ['base-sepolia', 'ethereum-sepolia'] },
]

/** One planet: the chain's own logo and name, its kind and its state. Nothing more until it is opened. */
function Planet({ net }: { net: NetworkDef }) {
  const { t } = useI18n()
  return (
    <li>
      <Link
        to={`/networks/${net.key}`}
        className="glass-inner flex min-h-[4.5rem] items-center gap-3 rounded-2xl p-3 transition-colors hover:bg-[var(--hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
        aria-label={t('Open the page of {network}', { network: net.name })}
      >
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--surface-strong)', boxShadow: `inset 0 0 0 2px ${net.color}` }}>
          <img src={NETWORK_LOGOS[net.key]} alt="" width={28} height={28} className="size-7" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{net.name}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]" style={{ color: 'var(--subtle)' }}>
            <span>{t(FAMILY_TEXT[net.family])}</span>
            <span aria-hidden="true">·</span>
            <span>{t(ENV_TEXT[net.environment])}</span>
            <StateBadge state={net.state} />
          </span>
        </span>
      </Link>
    </li>
  )
}

/** The way in: a small sun for Web3 and one planet for each chain. No numbers here; the figures live on the page of each network. */
export function NetworksOverview() {
  const { t } = useI18n()
  return (
    <section aria-labelledby="networks-title" className="space-y-5">
      <div className="flex flex-col items-center gap-2 text-center">
        <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-full text-xs font-bold" style={{ background: 'radial-gradient(circle at 35% 30%, #FFD66B, #F5A524 70%)', color: '#3A2400', boxShadow: '0 0 0 6px color-mix(in srgb, #F5A524 18%, transparent)' }}>
          Web3
        </span>
        <h1 id="networks-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Networks')}</h1>
        <p className="max-w-xl text-sm" style={{ color: 'var(--muted)' }}>{t('Each blockchain is its own planet. Open one to see what is happening on the whole network. What a single address did is a separate view.')}</p>
      </div>
      {GROUPS.map((g) => (
        <section key={g.id} aria-labelledby={`g-${g.id}`}>
          <h2 id={`g-${g.id}`} className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--subtle)' }}>{t(g.title)}</h2>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {g.keys.flatMap((k) => {
              const net = networkByKey(k)
              return net ? [<Planet key={k} net={net} />] : []
            })}
          </ul>
        </section>
      ))}
    </section>
  )
}

function Unavailable({ items }: { items: UnavailableMetric[] }) {
  const { t } = useI18n()
  if (items.length === 0) return null
  return (
    <details className="text-xs" style={{ color: 'var(--muted)' }}>
      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold" style={{ color: 'var(--accent)' }}>{t('What is not shown, and why ({n})', { n: items.length })}</summary>
      <ul className="mt-1 space-y-1">
        {items.map((u) => (
          <li key={u.id}>
            <span className="font-semibold" style={{ color: 'var(--ink-2)' }}>{t(METRIC_LABEL[u.id])}:</span> {t(UNAVAILABLE_TEXT[u.reason])}
          </li>
        ))}
      </ul>
    </details>
  )
}

/** The metrics, the gaps and the sources of one section, with the freshness said once. */
function StatsBody({ net, data }: { net: NetworkDef; data: NetworkStatsResponse }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const stale = data.metrics.filter((m) => m.freshness === 'stale')
  const oldest = data.metrics.map((m) => m.retrievedAt).sort()[0]
  return (
    <div className="space-y-3">
      {stale.length > 0 && <Notice>{t('{n} of these figures are the last good reading, kept because the source did not answer. Each shows its own time.', { n: stale.length })}</Notice>}
      {data.metrics.length > 0 ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.metrics.map((m: Metric) => <MetricCard key={m.id} metric={m} family={net.family} />)}</ul>
      ) : (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No figure could be read for this network right now. This is not zero activity.')}</p>
      )}
      <Unavailable items={data.unavailable} />
      {oldest && (
        <p className="text-xs" style={{ color: 'var(--subtle)' }}>
          {t('Read {time}.', { time: f.time(oldest) })}{' '}
          {data.sources.length > 0 ? `${t('Sources')}: ${data.sources.map((s) => t(SOURCES[s]?.label ?? s)).join(', ')}.` : ''}
        </p>
      )}
    </div>
  )
}

function Section({ net, section, title, empty }: { net: NetworkDef; section: 'network' | 'apps'; title: string; empty: string }) {
  const { t } = useI18n()
  const offered = NETWORK_METRICS[net.key]?.[section] ?? []
  const query = useNetworkStats(net, section, offered.length > 0)
  const description = section === 'network' ? t('Whole network. These figures do not depend on any address or wallet.') : t('Applications as DefiLlama reports them. Names and totals are theirs, not verified by Meridian.')
  return (
    <Card title={title} description={description}>
      <p className="mb-3 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--accent)' }}>{t(SCOPE_NETWORK)}</p>
      {offered.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{empty}</p>
      ) : query.isPending ? (
        <p className="text-sm" role="status" style={{ color: 'var(--muted)' }}>{t('Reading the network...')}</p>
      ) : query.isError || !query.data ? (
        <Notice>{t('The network could not be read right now. This says nothing about its activity.')}</Notice>
      ) : (
        <StatsBody net={net} data={query.data} />
      )}
    </Card>
  )
}

/** The page of one network: what it is, its activity as a whole, its applications where a source exists, and the way to look at an address. */
export function NetworkPage({ net }: { net: NetworkDef }) {
  const { t } = useI18n()
  const appsEmpty = net.key === 'hyperevm' ? t('No source separates HyperEVM from HyperCore, so no application figures are shown.') : net.environment === 'testnet' ? t('Test networks have no market figures.') : t('No free source for applications was found.')
  return (
    <section aria-labelledby="network-title" className="space-y-4">
      <nav aria-label={t('Where you are')} className="flex items-center gap-1 text-sm">
        <Link to="/networks" className="inline-flex min-h-11 items-center gap-1 font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
          <ChevronLeft className="size-4" aria-hidden="true" /> {t('All networks')}
        </Link>
        <span aria-hidden="true" style={{ color: 'var(--subtle)' }}>/</span>
        <span aria-current="page" style={{ color: 'var(--ink-2)' }}>{net.name}</span>
      </nav>

      <header className="glass flex flex-wrap items-center gap-4 rounded-3xl p-5">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full" style={{ background: 'var(--surface-strong)', boxShadow: `inset 0 0 0 3px ${net.color}` }}>
          <img src={NETWORK_LOGOS[net.key]} alt="" width={36} height={36} className="size-9" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 id="network-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{net.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--subtle)' }}>
            <span>{t(FAMILY_TEXT[net.family])}</span>
            <span aria-hidden="true">·</span>
            <span>{t(ENV_TEXT[net.environment])}</span>
            <span aria-hidden="true">·</span>
            <span>{t('Native asset: {symbol}', { symbol: net.symbol })}</span>
            <StateBadge state={net.state} />
          </p>
          <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>{t(ARCH_TEXT[net.family])}</p>
        </div>
      </header>

      <Section net={net} section="network" title={t('Network activity')} empty={t('No free source for network-wide figures was found.')} />
      <Section net={net} section="apps" title={t('Applications and protocols')} empty={appsEmpty} />

      <Card title={t('Look at an address on {network}', { network: net.name })} description={t('A separate view about one public address. It does not change the network figures above, and they do not describe the address.')}>
        <p className="mb-3 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--accent)' }}>{t(SCOPE_ADDRESS)}</p>
        <div>
          <button
            type="button"
            onClick={() => {
              requestLookup(net.key)
              navigate('/wallets')
            }}
            className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold"
          >
            <Search className="size-4" aria-hidden="true" /> {t('Inspect an address on {network}', { network: net.name })}
          </button>
        </div>
      </Card>
    </section>
  )
}

function NotFound() {
  const { t } = useI18n()
  return (
    <Card title={t('Network not found')} description={t('There is no network with that name.')}>
      <Link to="/networks" className="inline-flex min-h-11 items-center font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('All networks')}</Link>
    </Card>
  )
}

/** /networks is the overview. /networks/<key> is the page of one network. */
export function Networks() {
  const path = usePath()
  const key = path.startsWith('/networks/') ? path.slice('/networks/'.length) : null
  if (key === null) return <NetworksOverview />
  const net = NETWORKS.find((n) => n.key === key && (n.state === 'active' || n.state === 'limited'))
  return net ? <NetworkPage key={net.key} net={net} /> : <NotFound />
}

export { ALWAYS_UNAVAILABLE, FRESHNESS_TEXT }
