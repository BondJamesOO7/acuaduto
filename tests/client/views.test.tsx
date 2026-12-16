import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ReactNode } from 'react'
import { ActivityCard, type ActivityCardProps } from '../../src/features/wallets/ActivityCard'
import { formattersFor, safeExplorerUrl, safeLogoUrl, txExplorerUrl } from '../../src/features/wallets/format'
import { TokensCard } from '../../src/features/wallets/TokensCard'
import { translations } from '../../src/lib/translations'
import { NO_FILTERS } from '../../src/shared/activityFilter'
import { HASH_1, HASH_2, sampleHistory } from '../fixtures/activityItems'
import { DisconnectedState, ErrorState, LoadingState, UnsupportedNetworkState } from '../../src/features/wallets/StateViews'
import { WalletView, type WalletViewProps } from '../../src/features/wallets/WalletView'
import { I18nProvider } from '../../src/lib/i18n'
import { activity, fail, ok, overview, token } from '../fixtures/overview'

const render = (node: ReactNode) => renderToString(<I18nProvider>{node}</I18nProvider>)
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')

function props(over: Partial<WalletViewProps> = {}): WalletViewProps {
  const o = over.overview ?? overview()
  return {
    overview: o,
    refreshing: false,
    onRefresh: () => undefined,
    tokens: { items: o.tokens.status === 'ok' ? o.tokens.data.items : [], hasMore: false, loading: false, loadMore: () => undefined },
    activity: { items: o.activity.status === 'ok' ? o.activity.data.items : [], hasMore: false, loading: false, loadMore: () => undefined },
    moreError: null,
    ...over,
  }
}

describe('state screens', () => {
  test('loading announces itself politely', () => {
    const html = render(<LoadingState />)
    expect(html).toContain('role="status"')
    expect(text(html)).toContain('Reading your wallet on Base Sepolia')
  })
  test('disconnected explains read only access and shows the connect control it is given', () => {
    const html = render(<DisconnectedState><button>CONNECT</button></DisconnectedState>)
    expect(text(html)).toContain('only reads')
    expect(html).toContain('CONNECT')
  })
  test('unsupported network names the supported one, says it is not a transaction, and offers the switch', () => {
    const html = render(<UnsupportedNetworkState chainId={8453} onSwitch={() => undefined} switching={false} failed={false} />)
    const t = text(html)
    expect(t).toContain('Base Sepolia')
    expect(t).toContain('(8453)')
    expect(t).toContain('not a transaction')
    expect(t).toContain('Switch to Base Sepolia')
    expect(html).toContain('role="alert"')
  })
  test('error shows a translated message for the code, never server text, and a retry button', () => {
    const t = text(render(<ErrorState code="provider_timeout" onRetry={() => undefined} />))
    expect(t).toContain('took too long')
    expect(t).toContain('Try again')
  })
})

describe('WalletView: success', () => {
  const html = render(<WalletView {...props()} />)
  const t = text(html)
  test('shows the exact native balance, the token and the activity', () => {
    expect(t).toContain('2.5')
    expect(t).toContain('ETH')
    expect(t).toContain('TUSD')
    expect(t).toContain('1.5')
    expect(t).toContain('Received')
  })
  test('links to the Base Sepolia explorer, opened safely', () => {
    expect(html).toContain('href="https://sepolia.basescan.org/tx/')
    expect(html).toContain('rel="noopener noreferrer"')
    expect(html).toContain(`href="https://sepolia.basescan.org/address/${overview().address}"`)
  })
  test('says it is a testnet, shows no prices, and says history may be incomplete', () => {
    expect(t).toContain('test network')
    expect(t).toContain('no prices or totals')
    expect(t).toContain('not the full history of the wallet')
    expect(t).not.toMatch(/\$|\bUSD\b|portfolio value|risk score/i)
  })
  test('offers a refresh action and names the sources', () => {
    expect(t).toContain('Refresh')
    expect(t).toContain('Balance: RPC')
    expect(t).toContain('Tokens and activity: Blockscout')
  })
})

describe('WalletView: empty wallet is not an error', () => {
  const o = overview({ nativeBalance: ok({ symbol: 'ETH', decimals: 18, raw: '0', formatted: '0' }, 'rpc'), tokens: ok({ items: [], dropped: 0, complete: true, nextCursor: null }), activity: ok({ items: [], dropped: 0, complete: true, nextCursor: null, warnings: [] }) })
  const html = render(<WalletView {...props({ overview: o })} />)
  test('says what is empty and shows no alert', () => {
    const t = text(html)
    expect(t).toContain('No tokens found for this wallet.')
    expect(t).toContain('No activity found for this wallet yet.')
    expect(t).toContain('0')
    expect(html).not.toContain('role="alert"')
  })
})

describe('WalletView: partial data and errors', () => {
  test('a failed token provider keeps the balance and the activity and says what is missing', () => {
    const html = render(<WalletView {...props({ overview: overview({ tokens: fail('provider_unavailable') }) })} />)
    const t = text(html)
    expect(t).toContain('Some data could not be loaded: the tokens')
    expect(t).toContain('The data provider is not available right now.')
    expect(t).toContain('2.5')
    expect(t).toContain('Received')
    expect(t).not.toContain('server text that the UI must not show')
  })
  test('a failed RPC keeps tokens and activity', () => {
    const t = text(render(<WalletView {...props({ overview: overview({ nativeBalance: fail('provider_timeout', 'rpc') }) })} />))
    expect(t).toContain('the balance')
    expect(t).toContain('took too long')
    expect(t).toContain('TUSD')
  })
  test('part of the history missing is stated', () => {
    const o = overview({ activity: ok({ items: [activity()], dropped: 0, complete: false, nextCursor: null, warnings: [{ code: 'provider_unavailable', message: 'x' }] }) })
    expect(text(render(<WalletView {...props({ overview: o })} />))).toContain('Part of the history could not be loaded')
  })
  test('a failed load more shows its own error', () => {
    expect(text(render(<WalletView {...props({ moreError: 'provider_rate_limited' })} />))).toContain('limiting requests')
  })
  test('refreshing disables the button and changes its label', () => {
    const html = render(<WalletView {...props({ refreshing: true })} />)
    expect(text(html)).toContain('Refreshing...')
    expect(html).toContain('disabled')
  })
})

describe('WalletView: pagination controls', () => {
  test('load more appears only when the API gave another page', () => {
    const none = text(render(<WalletView {...props()} />))
    expect(none).not.toContain('Load more tokens')
    expect(none).not.toContain('Load older activity')
    const more = props({ tokens: { items: [token()], hasMore: true, loading: false, loadMore: () => undefined }, activity: { items: [activity()], hasMore: true, loading: false, loadMore: () => undefined } })
    const t = text(render(<WalletView {...more} />))
    expect(t).toContain('Load more tokens')
    expect(t).toContain('Load older activity')
  })
})

describe('untrusted data is never rendered as markup or as an unsafe link', () => {
  test('token text is escaped, spam tokens are hidden behind a toggle', () => {
    const evil = token({ contract: '0x5555555555555555555555555555555555555555', symbol: '<script>alert(1)</script>', name: '<img src=x onerror=alert(1)>', flags: ['possible-spam'] })
    const html = render(<WalletView {...props({ tokens: { items: [token(), evil], hasMore: false, loading: false, loadMore: () => undefined } })} />)
    expect(html).not.toContain('<script>alert')
    expect(html).not.toContain('<img src=x')
    expect(text(html)).toContain('Show 1 possible spam tokens')
  })
  test('only https logos are loaded, and only with no referrer', () => {
    expect(safeLogoUrl({ logoUrl: 'https://cdn.example.test/a.png' })).toBe('https://cdn.example.test/a.png')
    expect(safeLogoUrl({ logoUrl: 'http://cdn.example.test/a.png' })).toBeNull()
    expect(safeLogoUrl({ logoUrl: 'javascript:alert(1)' })).toBeNull()
    const withLogo = render(<WalletView {...props({ tokens: { items: [token({ logoUrl: 'https://cdn.example.test/a.png' })], hasMore: false, loading: false, loadMore: () => undefined } })} />)
    expect(withLogo).toContain('referrerPolicy="no-referrer"')
  })
  test('explorer links must point at the Base Sepolia explorer', () => {
    expect(safeExplorerUrl('https://sepolia.basescan.org/tx/0x1')).toBe('https://sepolia.basescan.org/tx/0x1')
    for (const bad of ['https://evil.test/tx/0x1', 'javascript:alert(1)', 'https://sepolia.basescan.org.evil.test/tx/1', '//evil.test']) expect(safeExplorerUrl(bad)).toBeNull()
    const html = render(<WalletView {...props({ activity: { items: [activity({ explorerUrl: 'https://evil.test/tx/1' })], hasMore: false, loading: false, loadMore: () => undefined } })} />)
    expect(html).not.toContain('evil.test')
  })
})

describe('formatting by language', () => {
  test('amounts follow the locale and stay exact', () => {
    expect(formattersFor('en').amount('1234500000000000000000', 18)).toBe('1,234.5')
    expect(formattersFor('pt').amount('1234500000000000000000', 18)).toBe('1.234,5')
    expect(formattersFor('en').amount('5', null)).toBeNull()
  })
})

describe('Activity Intelligence view', () => {
  const rows = sampleHistory()
  const section = ok({ items: rows, dropped: 0, complete: false, nextCursor: 'more', warnings: [] })
  const draw = (extra: Partial<ActivityCardProps> = {}) => text(render(<ActivityCard section={section} items={rows} hasMore loadingMore={false} onLoadMore={() => undefined} {...extra} />))

  test('shows the interpreted type, the amount, the status and the network, and the transaction link', () => {
    const html = render(<ActivityCard section={section} items={rows} hasMore loadingMore={false} onLoadMore={() => undefined} />)
    const t = text(html)
    for (const word of ['Sent', 'Token approval', 'Bet', 'Market creation', 'Contract interaction', 'Received']) expect(t).toContain(word)
    expect(t).toContain('Completed')
    expect(t).toContain('Failed')
    expect(t).toContain('Pending')
    expect(t).toContain('Base Sepolia')
    expect(t).toContain('1 ETH')
    expect(html).toContain(`href="https://sepolia.basescan.org/tx/${HASH_1}"`)
    expect(t).not.toMatch(/rejected/i)
  })
  test('says the history is not complete, and what is loaded', () => {
    const t = draw()
    expect(t).toContain('It is not the full history of the wallet')
    expect(t).toContain('Loaded: 6 events from 6 transactions.')
    expect(t).toContain('More history is available.')
    expect(t).toContain('Load older activity')
  })
  test('has accessible search and filters', () => {
    const html = render(<ActivityCard section={section} items={rows} hasMore loadingMore={false} onLoadMore={() => undefined} />)
    expect(html).toContain('type="search"')
    for (const label of ['Search activity', 'Filter by type', 'Filter by status', 'Filter by asset']) expect(text(html)).toContain(label)
    expect(html.match(/<select/g)).toHaveLength(3)
  })
  test('details name the interpretation basis and keep the exact hash', () => {
    const html = render(<ActivityCard section={section} items={rows} hasMore loadingMore={false} onLoadMore={() => undefined} />)
    expect(html).toContain(HASH_1)
    expect(text(html).replace(/&quot;/g, '"')).toContain('only from the method name "approve". The contract was not checked.')
    expect(text(html)).toContain('Read from the data reported by the indexer.')
    expect(html).toContain('aria-label="Copy the transaction hash"')
  })
  test('a search with no match shows a specific empty state, a way to clear it, and a hint to load older activity', () => {
    const t = draw({ initialFilters: { ...NO_FILTERS, query: 'zzzz-nothing' } })
    expect(t).toContain('No loaded activity matches your search or filters.')
    expect(t).toContain('Clear search and filters')
    expect(t).toContain('Only the activity already loaded is searched.')
    expect(t).toContain('0 of 6 loaded events match.')
    expect(t).not.toContain('No activity found for this wallet yet.')
  })
  test('filters narrow the list and still offer to clear', () => {
    const t = draw({ initialFilters: { ...NO_FILTERS, type: 'bet' } })
    expect(t).toContain('1 of 6 loaded events match.')
    expect(t).toContain('Clear search and filters')
  })
  test('an empty wallet is not a "no results" state', () => {
    const t = text(render(<ActivityCard section={ok({ items: [], dropped: 0, complete: true, nextCursor: null, warnings: [] })} items={[]} hasMore={false} loadingMore={false} onLoadMore={() => undefined} />))
    expect(t).toContain('No activity found for this wallet yet.')
    expect(t).not.toContain('Search activity')
  })
  test('the dashboard shows only the latest rows, without filters', () => {
    const html = render(<ActivityCard section={section} items={rows} hasMore={false} loadingMore={false} onLoadMore={() => undefined} limit={2} />)
    expect(html).not.toContain('type="search"')
    expect(html.match(/<li /g)).toHaveLength(2)
  })
  test('a transaction with several events says so', () => {
    const two = [activity({ id: 'a:0', hash: 'a'.repeat(64), logIndex: 0 }), activity({ id: 'a:1', hash: 'a'.repeat(64), logIndex: 1 })]
    expect(text(render(<ActivityCard section={ok({ items: two, dropped: 0, complete: true, nextCursor: null, warnings: [] })} items={two} hasMore={false} loadingMore={false} onLoadMore={() => undefined} />))).toContain('One of 2 events in the same transaction.')
  })
  test('a link that is not a Base Sepolia transaction link is not rendered', () => {
    expect(txExplorerUrl({ hash: HASH_1, explorerUrl: `https://sepolia.basescan.org/tx/${HASH_1}` })).toBe(`https://sepolia.basescan.org/tx/${HASH_1}`)
    expect(txExplorerUrl({ hash: HASH_1, explorerUrl: `https://evil.test/tx/${HASH_1}` })).toBeNull()
    expect(txExplorerUrl({ hash: '0x12', explorerUrl: 'https://sepolia.basescan.org/tx/0x12' })).toBeNull()
    expect(txExplorerUrl({ hash: HASH_1, explorerUrl: `https://sepolia.basescan.org/tx/${HASH_2}` })).toBeNull()
  })
})

describe('Token presentation', () => {
  const draw = (items: ReturnType<typeof token>[], hasMore = false) => render(<TokensCard section={ok({ items, dropped: 0, complete: !hasMore, nextCursor: null })} items={items} hasMore={hasMore} loadingMore={false} onLoadMore={() => undefined} />)
  test('shows name, symbol, exact amount, short contract, copy and explorer actions', () => {
    const html = draw([token({ raw: '1234567890', decimals: 6, formatted: '1234.56789' })])
    const t = text(html)
    expect(t).toContain('Test Dollar')
    expect(t).toContain('TUSD')
    expect(t).toContain('1,234.56789 TUSD')
    expect(t).toContain('0x3333...3333')
    expect(html).toContain('aria-label="Copy the contract address"')
    expect(html).toContain('href="https://sepolia.basescan.org/token/0x3333333333333333333333333333333333333333"')
    expect(html).toContain('title="1234.56789 TUSD"')
  })
  test('says name and symbol are not verified and that a token called USDC is not necessarily the official one', () => {
    const t = text(draw([token({ symbol: 'USDC', name: 'USD Coin' })]))
    expect(t).toContain('not verified')
    expect(t).toContain('not necessarily the official USDC')
    expect(t).not.toMatch(/\$|verified token|official token/i)
  })
  test('missing name and symbol use neutral fallbacks and do not break', () => {
    const t = text(draw([token({ name: null, symbol: null, decimals: null, formatted: null, flags: ['missing-metadata'] })]))
    expect(t).toContain('Unknown token')
    expect(t).toContain('0x3333...3333')
    expect(t).toContain('Incomplete token data')
    expect(t).toContain('(raw units)')
  })
  test('different decimals and very large values stay exact', () => {
    const big = draw([token({ contract: '0x1111111111111111111111111111111111111111', decimals: 18, raw: '123456789012345678901234567890', formatted: '123456789012.34567890123456789', symbol: 'BIG' }), token({ contract: '0x2222222222222222222222222222222222222222', decimals: 0, raw: '42', formatted: '42', symbol: 'ZERO' })])
    const t = text(big)
    expect(t).toContain('123,456,789,012.345678 BIG')
    expect(t).toContain('42 ZERO')
  })
  test('no prices, values or totals', () => {
    expect(text(draw([token()]))).not.toMatch(/\$|USD value|market cap|total value|portfolio/i)
  })
})

describe('Data notices', () => {
  test('a failed update says the data may be out of date and keeps showing the data', () => {
    const t = text(render(<WalletView {...props({ stale: true })} />))
    expect(t).toContain('The data could not be updated, so what you see may be out of date.')
    expect(t).toContain('2.5')
  })
  test('a failed refresh shows its reason', () => {
    expect(text(render(<WalletView {...props({ refreshError: 'provider_rate_limited' })} />))).toContain('The data provider is limiting requests.')
  })
  test('a stale section says it is the last good reading', () => {
    const o = overview({ tokens: { status: 'ok', source: 'blockscout', fetchedAt: '2026-12-16T13:00:00.000Z', cached: true, data: { items: [token()], dropped: 0, complete: true, nextCursor: null }, stale: { code: 'provider_timeout', message: 'x' } } })
    expect(text(render(<WalletView {...props({ overview: o })} />))).toContain('Showing the last successful reading of the tokens.')
  })
  test('the texts exist in Portuguese and Spanish', () => {
    for (const key of ['The data could not be updated, so what you see may be out of date.', 'No loaded activity matches your search or filters.', 'Clear search and filters', 'Token approval', 'Bet', 'Market creation']) {
      expect(translations.pt[key]).toBeString()
      expect(translations.es[key]).toBeString()
    }
  })
})
