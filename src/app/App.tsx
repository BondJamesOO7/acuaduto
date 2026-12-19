import { ConnectKitButton } from 'connectkit'
import { Bell, Bot, FolderKanban, Globe2, LayoutDashboard, Moon, Sun, Telescope, Wallet, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { BRAND } from '@/config/brand'
import { useT } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { AppLogo } from '@/ui/AppLogo'
import { LanguageSwitcher } from '@/ui/LanguageSwitcher'
import { Card } from '@/ui/Card'
import { NativeAccount, NoAnalysis } from '@/features/network/NativeAccount'
import { useSelection } from '@/features/network/selection'
import { SelectionBar } from '@/features/network/ui'
import { Link, Redirect, usePath } from './router'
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
  // The analysis exists for Base Sepolia only. For any other network the modules say so; Wallets reads the account natively.
  const elsewhere = selection.network.key !== 'base-sepolia'

  useEffect(() => {
    document.title = route ? `${t(route.label)} · ${BRAND.name}` : `${t('Page not found')} · ${BRAND.name}`
  }, [route, t])

  return (
    <div className="mx-auto min-h-dvh max-w-6xl px-4 pb-16 pt-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link to="/dashboard" className="flex items-center gap-2.5" style={{ color: 'var(--accent)' }} aria-label={BRAND.name}>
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
      {route?.path !== '/networks' && <SelectionBar />}

      <main>
        {path === '/' ? <Redirect to="/dashboard" /> : !Screen ? <NotFound /> : elsewhere && route?.path !== '/networks' ? (route?.path === '/wallets' ? <NativeWalletsPage /> : <NoAnalysis net={selection.network} module={t(route?.label ?? '')} />) : <Screen />}
      </main>
    </div>
  )
}
