import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ReactNode } from 'react'
import { formattersFor, safeExplorerUrl, safeLogoUrl } from '../../src/features/wallets/format'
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
    expect(t).toContain('may be incomplete')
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
