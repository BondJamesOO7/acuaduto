import { Moon, Sun } from 'lucide-react'
import { Link } from '@/app/router'
import { BRAND } from '@/config/brand'
import { NetworkAqueduct } from '@/features/dashboard/NetworkAqueduct'
import { InstallButton } from './InstallButton'
import { useT } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { LanguageSwitcher } from '@/ui/LanguageSwitcher'

/** The front page: the aqueduct and its networks, and one way in. */
export function Home() {
  const t = useT()
  const { theme, toggle } = useTheme()
  return (
    <div className="mx-auto flex min-h-dvh max-w-4xl flex-col px-4 pb-10 pt-6">
      <header className="flex items-center justify-end gap-2">
        <LanguageSwitcher />
        <button type="button" onClick={toggle} aria-label={t('Switch theme')} className="glass flex size-11 items-center justify-center rounded-full" style={{ color: 'var(--ink)' }}>
          {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
      </header>
      <main className="flex flex-1 flex-col justify-center gap-6">
        <h1 className="display text-center text-4xl font-semibold sm:text-5xl" style={{ color: 'var(--ink)' }}>{BRAND.name}</h1>
        <NetworkAqueduct />
        <Link to="/dashboard" className="btn-primary mx-auto inline-flex min-h-12 items-center rounded-full px-10 text-base font-semibold">
          {t('Enter')}
        </Link>
        <InstallButton />
      </main>
    </div>
  )
}
