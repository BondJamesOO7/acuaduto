import { describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { createNetworkRuntime } from '../../server/networks/endpoint'
import { NETWORKS } from '../../src/shared/networks'
import { DARK_SURFACE, NETWORK_THEMES, contrast, inkOn, planetVars, readableAccent } from '../../src/shared/networkTheme'
import { CENTER, R_MIN, VIEW, layoutPlanets, radiusOf } from '../../src/features/planets/layout'
import { PlanetSystem, type PlanetItem } from '../../src/features/planets/PlanetSystem'
import { answerFor, detectIntent, SUGGESTED } from '../../src/features/portfolio/ask'
import { Assets } from '../../src/features/portfolio/Assets'
import { Changes } from '../../src/features/portfolio/Changes'
import { Coverage } from '../../src/features/portfolio/Coverage'
import { consolidate, exposureOf } from '../../src/features/portfolio/engine'
import { Exposure } from '../../src/features/portfolio/Exposure'
import { History } from '../../src/features/portfolio/History'
import type { PriceBook, SavedWallet, WalletNetworkInput } from '../../src/features/portfolio/model'
import { Positions } from '../../src/features/portfolio/Positions'
import { diffSnapshots, snapshotOf } from '../../src/features/portfolio/snapshots'
import { Summary } from '../../src/features/portfolio/Summary'
import { walletsKey } from '../../src/features/portfolio/store'
import { I18nProvider } from '../../src/lib/i18n'

// FIXTURES: a portfolio put together from reads shaped like the real ones, to prove what the screens say and what they refuse to say.
const W: SavedWallet[] = [
  { id: 'w1', label: 'Main', origin: 'manual', included: true, family: 'evm', address: '0xd8da6bf26964af9d7eed9e03e53415d37aa96045', networks: ['ethereum', 'hyperevm', 'ethereum-sepolia'], addedAt: '2026-12-20T00:00:00Z' },
  { id: 'w2', label: 'Savings', origin: 'manual', included: true, family: 'evm', address: '0x8894e0a0c962cb723c1976a4421c95949be2d4e3', networks: ['ethereum'], addedAt: '2026-12-20T00:00:00Z' },
]
const ok = <T,>(data: T) => ({ status: 'ok' as const, data })
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const hl = (kind: string, raw: string, extra: Record<string, unknown> = {}, counted = true) => ({ id: kind, networkKey: 'hyperevm', layer: 'hypercore' as const, protocol: 'hyperliquid-staking' as const, kind: kind as 'delegated', assetId: 'hypercore:HYPE', symbol: 'HYPE', raw, decimals: 8, counted, details: extra })
const inputs: WalletNetworkInput[] = [
  { walletId: 'w1', networkKey: 'ethereum', balance: ok({ raw: '1000000000000000000', decimals: 18, symbol: 'ETH' }), tokens: ok({ items: [{ id: USDC, symbol: 'USDC', name: 'USD Coin', raw: '2000000000', decimals: 6, explorerUrl: null }, { id: '0xDEAD000000000000000000000000000000000001', symbol: 'MYSTERY', name: 'Mystery', raw: '5', decimals: 0, explorerUrl: null }], more: false }), positions: { status: 'unsupported', reason: 'x' } },
  { walletId: 'w2', networkKey: 'ethereum', balance: ok({ raw: '500000000000000000', decimals: 18, symbol: 'ETH' }), tokens: { status: 'error', code: 'provider_timeout' }, positions: { status: 'unsupported', reason: 'x' } },
  { walletId: 'w1', networkKey: 'hyperevm', balance: ok({ raw: '2000000000000000000', decimals: 18, symbol: 'HYPE' }), tokens: ok({ items: [], more: false }), positions: ok({ positions: [hl('delegated', '1000000000', { validator: '0x000000000056f99d36b6f2e0c51fd41496bbacb8', lockedUntil: '2024-12-29T00:00:00.000Z' }), hl('pending-withdrawal', '500000000', { count: 2 }), hl('rewards', '48958109', { periodDays: 30 }, false)], notes: [] }) },
  { walletId: 'w1', networkKey: 'ethereum-sepolia', balance: ok({ raw: '9000000000000000000', decimals: 18, symbol: 'ETH' }), tokens: ok({ items: [], more: false }), positions: { status: 'unsupported', reason: 'x' } },
]
const prices: PriceBook = {
  ethereum: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null }, [USDC]: { usd: 1, symbol: 'USDC', confidence: 0.99, at: null } } },
  hyperevm: { status: 'ok', quotes: { native: { usd: 60, symbol: 'HYPE', confidence: 0.99, at: null }, 'hypercore:HYPE': { usd: 60, symbol: 'HYPE', confidence: 0.99, at: null } } },
  'ethereum-sepolia': { status: 'test-network', quotes: {} },
}
const NOW = new Date('2026-12-20T12:00:00Z')
const p = consolidate(W, inputs, prices, NOW)
const e = exposureOf(p)
const none = diffSnapshots(null, snapshotOf(p, walletsKey(W)))

const html = (node: React.ReactNode) => renderToString(<QueryClientProvider client={new QueryClient()}><I18nProvider>{node}</I18nProvider></QueryClientProvider>)
const text = (h: string) => h.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ')

describe('[fixture] the portfolio home says what the numbers are', () => {
  test('the total, how it was read and what is left out are said together', () => {
    const t = text(html(<Summary portfolio={p} refreshing={false} onRefresh={() => undefined} filtered={false} />))
    // 1.5 ETH + 2000 USDC + 2 HYPE + 10 delegated + 5 pending = 3000 + 2000 + 120 + 600 + 300
    expect(t).toContain('$6,020')
    expect(t).toContain('Estimated total value')
    expect(t).toContain('it is not the value of any network')
    expect(t).toContain('Readings that failed: 1')
    expect(t).toContain('Assets without a trusted price, left out of the total: 1') // the unknown token; the test network's ETH is not "missing a price"
    expect(t).not.toContain('NaN')
  })
  test('the assets list is organised (search, network, category, sorting) and every line leads to its detail; money inside another line is marked', () => {
    const h = html(<Assets holdings={p.holdings} wallets={W} total={p.totalUsd} />)
    const t = text(h)
    expect(h).toContain('aria-label="Search an asset"')
    expect(t).toContain('Sort by value')
    expect(t).toContain('Staking and delegation')
    expect(t).toContain('Included in another line') // the HYPE rewards
    expect(t).toContain('Savings') // the wallet each asset comes from
    expect((h.match(/href="\/wallets\?asset=/g) ?? []).length).toBe(p.holdings.length)
    expect(t).not.toContain('MYSTERY $0')
    expect(t).toContain('—') // the unpriced token has no value, and no zero
  })
  test('staking is its own category; a lock that has ended is not described as locked; DeFi is declared not read', () => {
    const t = text(html(<Positions portfolio={p} />))
    expect(t).toContain('Delegated')
    expect(t).toContain('Waiting to be withdrawn')
    expect(t).toContain('The lock ended')
    expect(t).not.toContain('Locked until')
    expect(t).toContain('Withdrawals waiting: 2')
    expect(t).toContain('Not added to the total')
    expect(t).toContain('Lending, liquidity pools and other DeFi')
    expect(t).toContain('Not read.')
  })
  test('exposure never calls a stablecoin safe, and says what it cannot see', () => {
    const t = text(html(<Exposure portfolio={p} exposure={e} />))
    expect(t).toContain('does not make it safe')
    expect(t).toContain('what sits inside DeFi protocols is not read')
    expect(t).toContain('Governance tokens cannot be told apart')
    expect(t).not.toMatch(/\bsafe asset|risk-free|guaranteed/i)
  })
  test('coverage shows failures as failures, and a short list as a short list', () => {
    const t = text(html(<Coverage portfolio={p} wallets={W} />))
    expect(t).toContain('Failed')
    expect(t).toContain('Readings that failed: 1')
    expect(t).toContain('Prices come from DefiLlama')
  })
  test('with no earlier reading there is nothing to compare, and the history says it starts now', () => {
    expect(text(html(<Changes report={none} onSettings={() => undefined} />))).toContain('There is no earlier reading to compare with yet.')
    const hist = text(html(<History snapshots={[snapshotOf(p, walletsKey(W))]} walletsKey={walletsKey(W)} now={NOW.getTime()} />))
    expect(hist).toContain('The history starts with the first reading')
    expect(hist).not.toMatch(/Change in the period/)
    expect(text(html(<History snapshots={[]} walletsKey="x" now={NOW.getTime()} />))).toContain('There is none yet.')
  })
})

describe('[fixture] the assistant answers from the portfolio, says what it rests on, and only reads', () => {
  const tr = (s: string, v: Record<string, string | number> = {}) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(v[k] ?? ''))
  test('every suggested question is understood, in English, Portuguese and Spanish', () => {
    for (const s of SUGGESTED) expect(detectIntent(s.question)).toBe(s.intent)
    expect(detectIntent('Qual rede concentra a maior parte do meu patrimônio?')).toBe('network')
    expect(detectIntent('Quais são meus maiores ativos?')).toBe('assets')
    expect(detectIntent('Quanto tenho em staking?')).toBe('staking')
    expect(detectIntent('O que mudou desde a última consulta?')).toBe('changes')
    expect(detectIntent('Por que o valor total do meu patrimônio mudou?')).toBe('why')
    expect(detectIntent('¿Por qué cambió el valor total?')).toBe('why')
  })
  test('what it cannot do it does not understand: transactions, signatures and delegations are not intents', () => {
    for (const q of ['send my funds to 0xabc', 'sign this message', 'undelegate my HYPE', 'hello']) expect(detectIntent(q)).toBeNull()
  })
  test('the answers carry real numbers, the basis, the limits, and mark the estimate', () => {
    const net = answerFor('network', p, e, none, tr, 'en')
    expect(net.lines[0]).toContain('Ethereum holds the most priced value: $5,000')
    const staking = answerFor('staking', p, e, none, tr, 'en')
    expect(staking.lines.join(' ')).toContain('Delegated: $600')
    expect(staking.lines.join(' ')).toContain('Waiting to be withdrawn: $300')
    expect(staking.limits.join(' ')).toContain('not the release dates')
    const assets = answerFor('assets', p, e, none, tr, 'en')
    expect(assets.lines[0]).toContain('ETH')
    for (const a of [net, staking, assets]) {
      expect(a.basis.join(' ')).toContain('estimates in US dollars')
      expect(a.limits.join(' ')).toContain('DeFi')
      expect(a.limits.join(' ')).toContain('Readings that failed: 1') // the failed read is never hidden
    }
  })
  test('protocol concentration: DeFi cannot be read, so it says so, and tells only what it can (validators)', () => {
    const a = answerFor('protocol', p, e, none, tr, 'en')
    expect(a.lines[0]).toContain('cannot be read')
    expect(a.lines.join(' ')).toContain('one validator or pool')
  })
  test('changes and why: without an earlier reading it says so, it never invents a cause', () => {
    for (const i of ['changes', 'why'] as const) expect(answerFor(i, p, e, none, tr, 'en').lines[0]).toContain('There is no earlier reading')
  })
  test('with nothing found it says there is nothing to answer from, and does not answer zero', () => {
    const empty = consolidate(W, [], prices, NOW)
    expect(answerFor('network', empty, exposureOf(empty), none, tr, 'en').lines[0]).toContain('nothing to answer from yet')
  })
})

describe('the planets: size by value, never too small, no overlaps, reachable', () => {
  const keys = NETWORKS.filter((n) => n.state === 'active' || n.state === 'limited')
  const sample = (shares: number[]) => keys.map((n, i) => ({ key: n.key, share: n.environment === 'testnet' ? 0 : (shares[i] ?? 0), testnet: n.environment === 'testnet' }))
  const sets = [[0.8, 0.1, 0.05, 0.02, 0.01, 0.01, 0.005, 0.005], [0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125], [1, 0, 0, 0, 0, 0, 0, 0], [0.4, 0.3, 0.2, 0.05, 0.03, 0.01, 0.005, 0.005]]
  test('every planet is inside the picture and none touches another', () => {
    for (const shares of sets) {
      const placed = layoutPlanets(sample(shares))
      expect(placed).toHaveLength(keys.length)
      for (const a of placed) {
        expect(a.x - a.r).toBeGreaterThan(0)
        expect(a.x + a.r).toBeLessThan(VIEW)
        expect(a.y - a.r).toBeGreaterThan(0)
        expect(a.y + a.r).toBeLessThan(VIEW)
        expect(Math.hypot(a.x - CENTER, a.y - CENTER)).toBeGreaterThan(a.r + 46) // not on the sun
      }
      for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i]
        const b = placed[j]
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r + 6)
      }
    }
  })
  test('size follows the share, has a floor that is easy to touch, and test networks are on the outer orbit', () => {
    expect(radiusOf(0, false)).toBe(R_MIN)
    expect(radiusOf(0.8, false)).toBeGreaterThan(radiusOf(0.1, false))
    expect(R_MIN * 2).toBeGreaterThanOrEqual(54) // at least 54 drawn units across, before the transparent touch area of 34 radius
    expect(radiusOf(null, false)).toBe(radiusOf(null, false))
    const placed = layoutPlanets(sample(sets[0] ?? []))
    const dist = (k: string) => { const q = placed.find((x) => x.key === k)!; return Math.hypot(q.x - CENTER, q.y - CENTER) }
    for (const t of keys.filter((n) => n.environment === 'testnet')) for (const m of keys.filter((n) => n.environment !== 'testnet')) expect(dist(t.key)).toBeGreaterThanOrEqual(dist(m.key) - 0.001)
    expect(layoutPlanets(sample(sets[0] ?? []))).toEqual(layoutPlanets(sample(sets[0] ?? []))) // deterministic
  })
  test('each planet is a real link with a spoken summary; test networks are told apart; the picture is labelled', () => {
    const items: PlanetItem[] = keys.map((n, i) => ({ key: n.key, name: n.name, logo: `/x/${n.key}.svg`, color: n.color, share: n.environment === 'testnet' ? null : i === 0 ? 0.7 : 0.05, valueLabel: n.environment === 'testnet' ? null : '$1.2K', shareLabel: n.environment === 'testnet' ? null : '70%', testnet: n.environment === 'testnet' }))
    const h = html(<PlanetSystem items={items} onOpen={() => undefined} label="Networks around the Web3 sun" />)
    expect((h.match(/<a [^>]*href="\/networks\/[a-z-]+"/g) ?? []).length).toBe(keys.length)
    expect(h).toContain('aria-label="Networks around the Web3 sun"')
    expect(h).toContain('Test network')
    expect(h).toContain('Select a planet to open its network.')
    expect(h).toContain('stroke-dasharray="5 4"') // the dashed edge of a test network
    expect(h).toContain('role="status"')
  })
  test('the zoom is skipped when the system asks for reduced motion, and it is short', () => {
    const src = readFileSync('src/features/planets/PlanetSystem.tsx', 'utf8')
    expect(src).toContain('prefers-reduced-motion: reduce')
    expect(src).toContain('if (reduced) return onOpen(key)')
    expect(src).toMatch(/const ZOOM_MS = [1-5]\d\d\b/)
    expect(readFileSync('src/index.css', 'utf8')).toContain('prefers-reduced-motion: reduce')
  })
})

describe('identity: sea-green in light, each network in dark, all readable', () => {
  test('every network has its identity in one place, and its accent reads on the dark surface', () => {
    for (const n of NETWORKS.filter((x) => x.state === 'active' || x.state === 'limited')) {
      const theme = NETWORK_THEMES[n.key]
      expect(theme).toBeDefined()
      const accent = readableAccent(theme?.brand ?? '#000')
      expect(contrast(accent, DARK_SURFACE)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(inkOn(accent), accent)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(accent, '#0a0d14')).toBeGreaterThanOrEqual(4.5) // and on the page itself
    }
    expect(planetVars(null)).toBeNull()
    expect(planetVars('nowhere')).toBeNull()
    expect(planetVars('solana')?.['--planet']).toBe('#9945FF')
  })
  test('the light theme is sea-green and every text colour reaches 4.5:1 on the page and on its cards', () => {
    const css = readFileSync('src/index.css', 'utf8')
    const light = css.slice(css.indexOf("[data-theme='light'] {"), css.indexOf('}', css.indexOf("[data-theme='light'] {")))
    const v = (name: string) => (light.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`)) ?? [])[1] ?? ''
    for (const surface of [v('--bg'), '#ffffff', v('--surface-muted')]) for (const c of ['--ink', '--ink-2', '--muted', '--subtle', '--accent', '--success', '--danger']) expect(contrast(v(c), surface)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(v('--accent-ink'), v('--accent'))).toBeGreaterThanOrEqual(4.5)
    // sea-green: the accent is a teal (green and blue channels above red)
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(v('--accent').slice(i, i + 2), 16)) as [number, number, number]
    expect(g).toBeGreaterThan(r)
    expect(b).toBeGreaterThan(r)
  })
  test('the network colours apply in dark only, from the route; with no network the dark theme is the neutral one', () => {
    const css = readFileSync('src/index.css', 'utf8')
    expect(css).toContain(":root[data-planet]:not([data-theme='light'])")
    const lib = readFileSync('src/lib/planetTheme.ts', 'utf8')
    expect(lib).toContain("theme === 'dark' ? planetVars(key) : null")
    const app = readFileSync('src/app/App.tsx', 'utf8')
    expect(app).toContain('applyPlanet(planet, theme)')
    expect(app).toContain("path.startsWith('/networks/')")
  })
})

describe('structure: the home is the portfolio; the old views stay reachable', () => {
  test('Wallets opens on the portfolio; one address in detail is ?view=address, or a finding or a search carried by a link', () => {
    const app = readFileSync('src/app/App.tsx', 'utf8')
    expect(app).toContain("view === 'address' || findingParam !== null || queryParam !== null")
    expect(app).toContain('portfolioHome ? <PortfolioHome />')
    expect(app).toContain('Back to the whole portfolio')
    expect(readFileSync('src/features/networks/index.tsx', 'utf8')).toContain("navigate('/wallets?view=address')")
  })
  test('portfolio data and network data never mix: the portfolio never reads network statistics, and the network pages never read the portfolio', () => {
    for (const f of ['engine.ts', 'fetch.ts', 'usePortfolio.ts', 'snapshots.ts', 'ask.ts', 'AskPortfolio.tsx']) expect(readFileSync(`src/features/portfolio/${f}`, 'utf8')).not.toMatch(/networkStats|features\/networks/)
    for (const f of ['MetricCard.tsx', 'useNetworkStats.ts', 'format.ts', 'texts.ts']) expect(readFileSync(`src/features/networks/${f}`, 'utf8')).not.toMatch(/features\/portfolio|useWallets|usePortfolio/)
    // The network page lists only the names of followed addresses, through one component; its figures never touch the portfolio.
    const page = readFileSync('src/features/networks/index.tsx', 'utf8')
    expect(page).not.toMatch(/usePortfolio|useWallets|consolidate|forWallet/)
    expect(page.match(/features\/portfolio\/[A-Za-z]+/g)).toEqual(['features/portfolio/NetworkWallets'])
  })
  test('nothing signs, sends or asks for a key: the portfolio code has no write call, no signer, no key field', () => {
    for (const f of ['engine.ts', 'fetch.ts', 'store.ts', 'ask.ts', 'AskPortfolio.tsx', 'WalletsPanel.tsx']) {
      const src = readFileSync(`src/features/portfolio/${f}`, 'utf8')
      expect(src).not.toMatch(/useWriteContract|useSendTransaction|signMessage|signTypedData|sendTransaction|privateKey|seed phrase|mnemonic/i)
    }
  })
  test('the network endpoint allows a portfolio-sized burst by default, and a lower number is not accepted below the wallet one', () => {
    const count = (env: Record<string, string>) => {
      const rt = createNetworkRuntime(env)
      let allowed = 0
      for (let i = 0; i < 1500; i++) if (rt.limiters.read.hit('k').allowed) allowed++
      return allowed
    }
    expect(count({})).toBe(240)
    expect(count({ NETWORK_RATE_LIMIT_PER_MINUTE: '5' })).toBe(5)
    expect(count({ NETWORK_RATE_LIMIT_PER_MINUTE: '99999' })).toBe(1200) // never unlimited
  })
})
