import { useState, type ComponentType } from 'react'
import { ConnectKitButton } from 'connectkit'
import { Bell, Bot, Telescope, FolderKanban, LayoutDashboard, Moon, Sun, Wallet } from 'lucide-react'
import { BRAND } from '@/config/brand'
import { T, useT } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { AppLogo } from '@/ui/AppLogo'
import { LanguageSwitcher } from '@/ui/LanguageSwitcher'
import { Dashboard } from '@/features/dashboard'
import { Wallets } from '@/features/wallets'
import { Projects } from '@/features/projects'
import { Alerts } from '@/features/alerts'
import { Discover } from '@/features/discover'
import { Assistant } from '@/features/assistant'

/**
 * The shell of the product: a header, the module navigation and the active module. A module is a folder in
 * src/features with one exported screen. To add one, create the folder and add one line to MODULES.
 */
interface ModuleDef {
  id: string
  label: string
  icon: ComponentType<{ className?: string }>
  screen: ComponentType
}

const MODULES: ModuleDef[] = [
  { id: 'dashboard', label: T('Dashboard'), icon: LayoutDashboard, screen: Dashboard },
  { id: 'wallets', label: T('Wallets'), icon: Wallet, screen: Wallets },
  { id: 'projects', label: T('Projects'), icon: FolderKanban, screen: Projects },
  { id: 'alerts', label: T('Alerts'), icon: Bell, screen: Alerts },
  { id: 'discover', label: T('Discover'), icon: Telescope, screen: Discover },
  { id: 'assistant', label: T('Assistant'), icon: Bot, screen: Assistant },
]

export default function App() {
  const t = useT()
  const { theme, toggle } = useTheme()
  const [active, setActive] = useState(MODULES[0].id)
  const Screen = (MODULES.find((m) => m.id === active) ?? MODULES[0]).screen

  return (
    <div className="mx-auto min-h-dvh max-w-6xl px-4 pb-16 pt-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5" style={{ color: 'var(--accent)' }}>
          <AppLogo />
          <span className="display text-xl font-semibold" style={{ color: 'var(--ink)' }}>{BRAND.name}</span>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <button
            type="button"
            onClick={toggle}
            aria-label={t('Switch theme')}
            className="glass flex size-11 items-center justify-center rounded-full"
            style={{ color: 'var(--ink)' }}
          >
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          <ConnectKitButton />
        </div>
      </header>

      <p className="mb-5 max-w-2xl text-sm" style={{ color: 'var(--muted)' }}>
        {t('One place for everything you follow in Web3')}
      </p>

      <nav aria-label={t('Modules')} className="mb-6 flex gap-2 overflow-x-auto pb-1">
        {MODULES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setActive(m.id)}
            aria-current={active === m.id ? 'page' : undefined}
            className="glass flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold"
            style={{ color: 'var(--ink)', outline: active === m.id ? '2px solid var(--accent)' : undefined }}
          >
            <m.icon className="size-4" />
            {t(m.label)}
          </button>
        ))}
      </nav>

      <main>
        <Screen />
      </main>
    </div>
  )
}
