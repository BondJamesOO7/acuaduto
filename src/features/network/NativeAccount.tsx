import { useEffect, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { CheckCircle2, CircleHelp, ExternalLink, Loader2, XCircle } from 'lucide-react'
import { TokenSecurityCard } from '@/features/portfolio/TokenSecurityCard'
import { ERROR_TEXT_KEYS, formattersFor } from '@/features/wallets/format'
import { Notice } from '@/features/wallets/parts'
import { T, useI18n } from '@/lib/i18n'
import { fetchNetworkSection, fetchPrices } from '@/services/network'
import { shortAddress } from '@/shared/address'
import type { ActivityPage, NativeActivity, NativeNft, NativeToken, NetworkSectionName, NetworkSectionResponse, NftsPage, TokensPage } from '@/shared/networkData'
import { useSpamTokens } from './spamTokens'
import { TOKEN_CHECK_NETWORKS } from '@/shared/networkData'
import { hasNfts, nftSupport } from '@/shared/nfts'
import { SOURCES, explorerLink, type NetworkDef } from '@/shared/networks'
import { orderTokens, tokenValue } from '@/shared/tokenOrder'
import type { PriceQuote } from '@/shared/portfolioData'
import { classifyToken, type TokenWarning } from '@/shared/tokenRisk'
import { Card } from '@/ui/Card'
import { SuiReading } from './SuiReading'
import { Capabilities } from './ui'

/** One section of an account, page by page. The key holds the network scope and the address: nothing is shared between accounts. */
export function useNativeSection(net: NetworkDef, address: string, section: NetworkSectionName) {
  return useInfiniteQuery({
    queryKey: ['native', net.scope, net.family === 'evm' ? address.toLowerCase() : address, section],
    queryFn: ({ pageParam }) => fetchNetworkSection(net.key, address, section, { cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last: NetworkSectionResponse<unknown>) => (last.result.status === 'ok' ? ((last.result.data as { nextCursor?: string | null }).nextCursor ?? undefined) : undefined),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

type Query = ReturnType<typeof useNativeSection>

/** Why a section shows no data: still loading, could not be read (and why) or not offered. Never an empty list for a failure. */
function Problem({ query, what }: { query: Query; what: string }) {
  const { t } = useI18n()
  const failed = query.data?.pages.find((p) => p.result.status === 'error')
  const code = failed && failed.result.status === 'error' ? failed.result.error.code : query.isError ? 'provider_unavailable' : null
  if (!code) return null
  return (
    <div role="alert" className="space-y-2 text-sm" style={{ color: 'var(--ink-2)' }}>
      <p>{t('Could not read {what}: {reason} This is not an empty result.', { what, reason: t(ERROR_TEXT_KEYS[code as keyof typeof ERROR_TEXT_KEYS] ?? ERROR_TEXT_KEYS.unknown) })}</p>
      <button type="button" onClick={() => void query.refetch()} className="glass-inner min-h-10 rounded-full px-4 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Try again')}</button>
    </div>
  )
}

function Loading() {
  const { t } = useI18n()
  return (
    <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }} role="status" aria-live="polite">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('Reading...')}
    </p>
  )
}

function Unsupported({ reason }: { reason: string }) {
  const { t } = useI18n()
  return <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('Not available on this network: {reason}', { reason: t(reason) })}</p>
}

function LoadMore({ query }: { query: Query }) {
  const { t } = useI18n()
  if (!query.hasNextPage) return null
  return (
    <button type="button" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} className="glass-inner flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>
      {query.isFetchingNextPage && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} {t('Load more')}
    </button>
  )
}

export function BalanceSection({ net, address }: { net: NetworkDef; address: string }) {
  const { t, lang } = useI18n()
  const query = useNativeSection(net, address, 'balance')
  const first = query.data?.pages[0]?.result
  const f = formattersFor(lang)
  const link = explorerLink(net, 'address', address)
  return (
    <Card title={t('Balance')}>
      {query.isPending ? <Loading /> : first?.status === 'ok' ? (
        <div className="space-y-1">
          <p className="text-2xl font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>
            {f.amount((first.data as { raw: string }).raw, net.decimals, 6) ?? '0'} {net.symbol}
          </p>
          <p className="text-xs" style={{ color: 'var(--subtle)' }}>{net.environment === 'testnet' ? t('Native balance on {network}. A test network has no market value; no prices are shown.', { network: net.name }) : t('Native balance on {network}. No prices are shown.', { network: net.name })}</p>
          {link && <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Open in {explorer}', { explorer: net.explorer.name })} <ExternalLink className="size-3.5" aria-hidden="true" /></a>}
        </div>
      ) : <Problem query={query} what={t('the balance')} />}
    </Card>
  )
}

const WARNING_TEXT: Record<TokenWarning, string> = {
  link: T('the name contains a website'),
  contact: T('the name asks you to contact someone'),
  lure: T('the name offers a prize or asks for a claim'),
  lookalike: T('the name uses letters that imitate others'),
  copy: T('the symbol copies a known token, at another address'),
}

function TokenRow({ token, net, marked, onToggle, value }: { token: NativeToken; net: NetworkDef; marked: boolean; onToggle: () => void; value: number | null }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const shown = token.decimals !== null ? f.amount(token.raw, token.decimals, 6) : null
  const [checking, setChecking] = useState(false)
  const { kind, warnings } = classifyToken(net.key, token)
  const checkNetwork = TOKEN_CHECK_NETWORKS.find((n) => n === net.key)
  return (
    <li className="glass-inner rounded-2xl px-3 py-2.5">
      <div className="flex items-center gap-3">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{token.symbol ?? token.name ?? t('Unnamed asset')}</span>
        <span className="mono block truncate text-xs" title={token.id} style={{ color: 'var(--subtle)' }}>{token.id.length > 20 ? shortAddress(token.id) : token.id}</span>
      </span>
      <span className="shrink-0 text-right text-sm tabular-nums" style={{ color: 'var(--ink)' }}>
        {shown ?? token.raw}
        {value !== null && <span className="block text-[11px]" style={{ color: 'var(--subtle)' }}>≈ {value.toLocaleString(lang, { style: 'currency', currency: 'USD' })}</span>}
        {shown === null && <span className="block text-[11px]" style={{ color: 'var(--subtle)' }}>{t('raw units')}</span>}
      </span>
      {token.explorerUrl && <a href={token.explorerUrl} target="_blank" rel="noopener noreferrer" aria-label={t('Open in {explorer}', { explorer: net.explorer.name })} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--hover)]" style={{ color: 'var(--subtle)' }}><ExternalLink className="size-4" aria-hidden="true" /></a>}
      </div>
      {kind === 'known' && <p className="mt-1 text-xs font-semibold" style={{ color: 'var(--success)' }}>{t('Known token')}</p>}
      {warnings.length > 0 && (
        <p className="mt-1 text-xs" style={{ color: 'var(--ink-2)' }}>
          <strong style={{ color: 'var(--danger)' }}>{t('Possible scam')}</strong>: {warnings.map((w) => t(WARNING_TEXT[w])).join(', ')}. {t('Do not visit links or approve anything because of this token.')}
        </p>
      )}
      {kind !== 'known' && <button type="button" onClick={onToggle} className="mr-4 min-h-10 text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--subtle)' }}>
        {marked ? t('Not spam') : t('Mark as spam')}
      </button>}
      {checkNetwork && /^0x[0-9a-fA-F]{40}$/.test(token.id) && (
        <>
          <button type="button" aria-expanded={checking} onClick={() => setChecking(!checking)} className="min-h-10 text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
            {t('Contract check')}
          </button>
          {checking && <TokenSecurityCard network={checkNetwork} contract={token.id} autoStart />}
        </>
      )}
    </li>
  )
}

/** Pages read on their own, so the order covers more than the first page. The rest stays behind "Load more". */
const AUTO_PAGES = 8
const SHOWN_AT_FIRST = 25
/** The shape the price endpoint accepts; anything else would refuse the whole request. */
const PRICE_ID = /^[A-Za-z0-9:_.<>-]{1,200}$/

async function readQuotes(network: string, ids: string[]): Promise<Record<string, PriceQuote>> {
  const quotes: Record<string, PriceQuote> = {}
  for (let at = 0; at < ids.length; at += 40) Object.assign(quotes, (await fetchPrices(network, ids.slice(at, at + 40))).quotes)
  return quotes
}

export function TokensSection({ net, address }: { net: NetworkDef; address: string }) {
  const { t } = useI18n()
  const query = useNativeSection(net, address, 'tokens')
  const pages = query.data?.pages ?? []
  const first = pages[0]?.result
  const items = pages.flatMap((p) => (p.result.status === 'ok' ? (p.result.data as TokensPage).items : []))
  const spam = useSpamTokens()
  const [limit, setLimit] = useState(SHOWN_AT_FIRST)

  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = query
  const reading = hasNextPage && !isError && pages.length < AUTO_PAGES
  useEffect(() => {
    if (reading && !isFetchingNextPage) void fetchNextPage()
  }, [reading, isFetchingNextPage, fetchNextPage])

  const ids = [...new Set(items.map((x) => x.id).filter((id) => PRICE_ID.test(id)))]
  const prices = useQuery({
    queryKey: ['token-prices', net.key, ids.join(',')],
    queryFn: () => readQuotes(net.key, ids),
    enabled: net.environment === 'mainnet' && !reading && ids.length > 0,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })

  const idOf = (x: NativeToken) => `${net.key}:${x.id}`
  const isMarked = (x: NativeToken) => spam.marked.includes(idOf(x))
  const order = orderTokens(net.key, items, prices.data ?? null, isMarked)
  const rows = (list: NativeToken[]) => (
    <ul className="space-y-2">
      {list.map((x) => <TokenRow key={x.id} token={x} net={net} marked={isMarked(x)} onToggle={() => spam.toggle(idOf(x))} value={tokenValue(x, prices.data?.[x.id])} />)}
    </ul>
  )
  const groups = [
    { title: t('Not verified'), list: order.unverified },
    { title: t('Suspects'), list: order.suspects },
    { title: t('Marked by you as spam'), list: order.marked },
  ]
  return (
    <Card title={t('Tokens')}>
      {query.isPending ? <Loading /> : first?.status === 'unsupported' ? <Unsupported reason={first.reason} /> : first?.status === 'ok' ? (
        <div className="space-y-3">
          {items.length > 0 && <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Sorted automatically. If you do not know where a token came from, do not interact with it.')}</p>}
          {(reading || prices.isLoading) && <Loading />}
          {prices.isError && <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Prices could not be read, so the tokens are not ordered by value.')}</p>}
          {items.length === 0 ? <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('The source lists no tokens for this address.')}</p> : rows(order.main.slice(0, limit))}
          {items.length > 0 && order.main.length === 0 && <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No known or priced token among the ones read.')}</p>}
          {order.main.length > limit && <button type="button" onClick={() => setLimit(limit + SHOWN_AT_FIRST)} className="glass-inner min-h-11 w-full rounded-2xl text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Show more')}</button>}
          {groups.map((group) => group.list.length > 0 && (
            <details key={group.title}>
              <summary className="min-h-10 cursor-pointer text-sm font-semibold" style={{ color: 'var(--ink-2)' }}>{group.title} ({group.list.length})</summary>
              <div className="mt-2">{rows(group.list)}</div>
            </details>
          ))}
          <Problem query={query} what={t('more tokens')} />
          {!reading && <LoadMore query={query} />}
        </div>
      ) : <Problem query={query} what={t('the tokens')} />}
    </Card>
  )
}

const STATUS_ICON = { success: CheckCircle2, failed: XCircle, unknown: CircleHelp } as const
const POSITION_TEXT = { block: T('Block'), slot: T('Slot'), checkpoint: T('Checkpoint'), 'block height': T('Block height') } as const

function ActivityRow({ item, net }: { item: NativeActivity; net: NetworkDef }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const Icon = STATUS_ICON[item.status]
  return (
    <li className="glass-inner rounded-2xl px-3 py-2.5">
      <div className="flex items-center gap-3">
      <Icon className="size-4 shrink-0" style={{ color: item.status === 'success' ? 'var(--success)' : item.status === 'failed' ? 'var(--danger)' : 'var(--subtle)' }} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>
          {item.method ?? t('Transaction')}
          {item.value && item.value.raw !== '0' ? ` · ${f.amount(item.value.raw, item.value.decimals, 6)} ${item.value.symbol}` : ''}
        </span>
        <span className="block truncate text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
          <span className="mono" title={item.id}>{shortAddress(item.id)}</span>
          {item.timestamp ? ` · ${f.time(item.timestamp)}` : ''}
          {item.position ? ` · ${t(POSITION_TEXT[item.position.label])} ${item.position.value}` : ''}
          {` · ${item.status === 'success' ? t('Completed') : item.status === 'failed' ? t('Failed') : t('Status unknown')}`}
        </span>
      </span>
      {item.explorerUrl && <a href={item.explorerUrl} target="_blank" rel="noopener noreferrer" aria-label={t('Open the transaction in {explorer}', { explorer: net.explorer.name })} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--hover)]" style={{ color: 'var(--subtle)' }}><ExternalLink className="size-4" aria-hidden="true" /></a>}
      </div>
      {item.sui && <SuiReading view={item.sui} />}
    </li>
  )
}

export function ActivitySection({ net, address }: { net: NetworkDef; address: string }) {
  const { t } = useI18n()
  const query = useNativeSection(net, address, 'activity')
  const pages = query.data?.pages ?? []
  const first = pages[0]?.result
  const items = pages.flatMap((p) => (p.result.status === 'ok' ? (p.result.data as ActivityPage).items : []))
  const coverage = first?.status === 'ok' ? (first.data as ActivityPage).coverage : null
  return (
    <Card title={t('Activity')} description={t('Read from a public source. It is not necessarily the full history of the address.')}>
      {query.isPending ? <Loading /> : first?.status === 'unsupported' ? <Unsupported reason={first.reason} /> : first?.status === 'ok' ? (
        <div className="space-y-3">
          {items.length === 0 ? <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('The source lists no activity for this address.')}</p> : <ul className="space-y-2">{items.map((x) => <ActivityRow key={x.id} item={x} net={net} />)}</ul>}
          {coverage && <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t(coverage)}</p>}
          <Problem query={query} what={t('more activity')} />
          <LoadMore query={query} />
        </div>
      ) : <Problem query={query} what={t('the activity')} />}
    </Card>
  )
}

const TRUST_TEXT = { verified: T('Flagged as verified by the source'), unverified: T('Not flagged as verified'), unknown: T('Not checked by any source') } as const

/**
 * The NFTs of an address, for the networks that have a source. They have no price and are not in any total, and no picture is loaded:
 * a token's picture is a link chosen by whoever made it. Collections that could not be read are listed as unreadable, not as empty.
 */
export function NftsSection({ net, address }: { net: NetworkDef; address: string }) {
  const { t } = useI18n()
  const support = nftSupport(net)
  const query = useNativeSection(net, address, 'nfts')
  if (!hasNfts(net)) return null
  const pages = query.data?.pages ?? []
  const first = pages[0]?.result
  const ok = pages.flatMap((p) => (p.result.status === 'ok' ? [p.result.data as NftsPage] : []))
  const items: NativeNft[] = ok.flatMap((p) => p.items)
  const collections = ok.flatMap((p) => p.collections ?? [])
  const hidden = ok.reduce((s, p) => s + (p.hidden ?? 0), 0)
  const unreadable = collections.filter((c) => !c.readable)
  return (
    <Card title={t('NFTs')} description={t('Collectibles the address holds. They have no price here and are not in the total.')}>
      {query.isPending ? <Loading /> : first?.status === 'unsupported' ? <Unsupported reason={first.reason} /> : first?.status === 'ok' ? (
        <div className="space-y-3">
          {collections.length > 0 && (
            <ul className="space-y-1 text-xs" style={{ color: 'var(--ink-2)' }} aria-label={t('Collections')}>
              {collections.filter((c) => c.readable && (c.count ?? 0) > 0).map((c) => (
                <li key={c.id}>{`${c.name ?? c.id}: ${c.count !== null && c.count > c.shown ? t('holds {count}, {shown} listed', { count: c.count, shown: c.shown }) : t('holds {count}', { count: c.count ?? 0 })}`}</li>
              ))}
            </ul>
          )}
          {items.length === 0 && unreadable.length === 0 ? <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('The source lists no NFTs for this address.')}</p> : (
            <ul className="space-y-2">
              {items.map((n) => (
                <li key={n.id} className="glass-inner flex items-center gap-3 rounded-2xl px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{n.name ?? n.tokenId}</span>
                    <span className="block truncate text-xs" style={{ color: 'var(--subtle)' }}>{n.collectionName ?? n.collectionId ?? ''}{n.collectionName || n.collectionId ? ' · ' : ''}{t(TRUST_TEXT[n.trust])}</span>
                  </span>
                  {n.explorerUrl && <a href={n.explorerUrl} target="_blank" rel="noopener noreferrer" aria-label={t('Open the NFT in {explorer}', { explorer: net.explorer.name })} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full" style={{ color: 'var(--accent)' }}><ExternalLink className="size-4" aria-hidden="true" /></a>}
                </li>
              ))}
            </ul>
          )}
          {unreadable.length > 0 && (
            <p className="text-xs" style={{ color: 'var(--ink-2)' }}>
              {t('Collections that could not be read (not a standard NFT contract, or an answer too large): {list}. What they hold is unknown, not zero.', { list: unreadable.map((c) => c.id).join(', ') })}
            </p>
          )}
          {hidden > 0 && <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Items the source flags as scam and leaves out: {n}.', { n: hidden })}</p>}
          <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t(support.note)}</p>
          <Problem query={query} what={t('more NFTs')} />
          <LoadMore query={query} />
        </div>
      ) : <Problem query={query} what={t('the NFTs')} />}
    </Card>
  )
}

/** The Wallets page for a network that is not Base Sepolia: balance, tokens and activity, each loaded and failing on its own. */
export function NativeAccount({ net, address }: { net: NetworkDef; address: string }) {
  const { t } = useI18n()
  return (
    <div className="space-y-4">
      <Card title={net.name} description={t('What can be read on {network}, from what source, and what is missing.', { network: net.name })}>
        <div className="space-y-3">
          <Capabilities net={net} />
          <ul className="space-y-1 text-xs" style={{ color: 'var(--subtle)' }}>
            {net.sources.map((id) => (
              <li key={id}>{t(SOURCES[id].label)}: {t(SOURCES[id].terms)}</li>
            ))}
          </ul>
          {net.sources.includes('routescan') && (
            <p className="text-xs" style={{ color: 'var(--subtle)' }}>
              <a href="https://routescan.io" target="_blank" rel="noopener noreferrer" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Powered by Routescan.io APIs')}</a>
            </p>
          )}
        </div>
      </Card>
      <BalanceSection net={net} address={address} />
      <TokensSection net={net} address={address} />
      <ActivitySection net={net} address={address} />
      <NftsSection net={net} address={address} />
      <Notice>{t('Only what the sources return is shown. A section that could not be read says so; it is never shown as zero or as empty.')}</Notice>
    </div>
  )
}

/** For the modules that need the analysis, on a network that does not have it yet: what is missing, and where the data still is. */
export function NoAnalysis({ net, module }: { net: NetworkDef; module: string }) {
  const { t } = useI18n()
  return (
    <Card title={t('{module} is not available for {network} yet', { module, network: net.name })}>
      <div className="space-y-3 text-sm" style={{ color: 'var(--ink-2)' }}>
        <p>{t('The analysis (sessions, patterns, alerts and the assistant) is built for Base Sepolia only. Nothing from another network is mixed into it.')}</p>
        <p>{t('Balance, tokens and activity of this address can still be read in Wallets.')}</p>
      </div>
    </Card>
  )
}
