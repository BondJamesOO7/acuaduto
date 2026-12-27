import { ConnectKitButton } from 'connectkit'
import { Bell, Bot, ChevronLeft, FolderKanban, Globe2, LayoutDashboard, Moon, Sun, Telescope, Wallet, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { BRAND } from '@/config/brand'
import { useT } from '@/lib/i18n'
import { applyPlanet } from '@/lib/planetTheme'
import { useTheme } from '@/lib/theme'
import { AppLogo } from '@/ui/AppLogo'
import { LanguageSwitcher } from '@/ui/LanguageSwitcher'
import { Card } from '@/ui/Card'
import { Home } from '@/features/home'
import { Privacy } from '@/features/privacy'
import { Roadmap } from '@/features/roadmap'
import { NativeAccount, NoAnalysis } from '@/features/network/NativeAccount'
import { useSelection } from '@/features/network/selection'
import { SelectionBar } from '@/features/network/ui'
import { PortfolioHome } from '@/features/portfolio'
import { Link, usePath, useSearchParam } from './router'
import { ROUTES, matchRoute } from './routes'

const ICONS: Record<string, LucideIcon> = {
  '/networks': Globe2,
  '/dashboard': LayoutDashboard,
  '/wallets': Wallet,
  '/projects': FolderKanban,
  '/alerts': Bell,
  '/discover': Telescope,
  '/assistant': Bot,
}

function NotFound() {
  const t = useT()
  return (
    <Card title={t('Page not found')} description={t('This address does not lead to a page of the app.')}>
      <Link to="/dashboard" className="btn-primary inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold">
        {t('Go to the dashboard')}
      </Link>
    </Card>
  )
}

function NativeWalletsPage() {
  const t = useT()
  const selection = useSelection()
  return (
    <section aria-labelledby="wallets-title" className="space-y-4">
      <h1 id="wallets-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Wallets')}</h1>
      {selection.address ? <NativeAccount key={`${selection.network.scope}:${selection.address}`} net={selection.network} address={selection.address} /> : <Card title={t('Look up an address')} description={t('Choose a network and paste a public address above to read it.')} />}
    </section>
  )
}

/** The shell: header, navigation and the page that matches the address in the browser. */
export default function App() {
  const t = useT()
  const { theme, toggle } = useTheme()
  const path = usePath()
  const route = matchRoute(path)
  const Screen = route?.screen
  const selection = useSelection()
  const view = useSearchParam('view')
  const findingParam = useSearchParam('finding')
  const queryParam = useSearchParam('q')
  // Wallets opens on the whole portfolio. One address in detail (history, findings) is reached with ?view=address, and by links that carry a finding or a search.
  const addressView = route?.path === '/wallets' && (view === 'address' || findingParam !== null || queryParam !== null)
  const portfolioHome = route?.path === '/wallets' && !addressView
  // The analysis exists for Base Sepolia only. For any other network the modules say so; Wallets reads the account natively.
  const elsewhere = selection.network.key !== 'base-sepolia'

  // The network whose identity the page takes: its own page, an address read on it, or an asset that lives on it. None: neutral.
  const assetParam = useSearchParam('asset')
  const walletNetwork = useSearchParam('network')
  const walletParam = useSearchParam('wallet')
  const planet = path.startsWith('/networks/') ? path.slice('/networks/'.length) : addressView ? selection.network.key : portfolioHome && walletParam ? walletNetwork : portfolioHome && assetParam ? assetParam.split('|')[0] ?? null : null
  useEffect(() => {
    applyPlanet(planet, theme)
  }, [planet, theme])

  useEffect(() => {
    document.title = path === '/' ? BRAND.name : path === '/roadmap' ? `Roadmap · ${BRAND.name}` : path === '/privacy' ? `Privacy · ${BRAND.name}` : route ? `${t(route.label)} · ${BRAND.name}` : `${t('Page not found')} · ${BRAND.name}`
  }, [path, route, t])

  // The front page stands on its own, without the app's header and modules.
  if (path === '/') return <Home />
  if (path === '/roadmap') return <Roadmap />
  if (path === '/privacy') return <Privacy />

  return (
    <div className="mx-auto min-h-dvh max-w-6xl px-4 pb-16 pt-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2.5" style={{ color: 'var(--accent)' }} aria-label={BRAND.name}>
          <AppLogo />
          <span className="display text-xl font-semibold" style={{ color: 'var(--ink)' }}>{BRAND.name}</span>
        </Link>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <button type="button" onClick={toggle} aria-label={t('Switch theme')} className="glass flex size-11 items-center justify-center rounded-full" style={{ color: 'var(--ink)' }}>
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <ConnectKitButton />
        </div>
      </header>

      <nav aria-label={t('Modules')} className="mb-6 flex flex-wrap gap-2">
        {ROUTES.map((r) => {
          const Icon = ICONS[r.path]
          const active = route?.path === r.path
          return (
            <Link key={r.path} to={r.path} onClick={() => { if (active) window.dispatchEvent(new CustomEvent('meridian:reselect', { detail: r.path })) }} aria-current={active ? 'page' : undefined} className="glass flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold" style={{ color: 'var(--ink)', outline: active ? '2px solid var(--accent)' : undefined }}>
              {Icon && <Icon className="size-4" />}
              {t(r.label)}
            </Link>
          )
        })}
      </nav>

      {/* Network pages describe a whole chain and do not depend on a wallet, so the wallet selection is not shown there. */}
      {route?.path !== '/networks' && !portfolioHome && <SelectionBar />}
      {addressView && (
        <p className="mb-3">
          <Link to="/wallets" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
            <ChevronLeft className="size-4" aria-hidden="true" /> {t('Back to the whole portfolio')}
          </Link>
        </p>
      )}

      <main>
        {portfolioHome ? <PortfolioHome /> : !Screen ? <NotFound /> : elsewhere && route?.path !== '/networks' ? (route?.path === '/wallets' ? <NativeWalletsPage /> : <NoAnalysis net={selection.network} module={t(route?.label ?? '')} />) : <Screen />}
      </main>
    </div>
  )
}
