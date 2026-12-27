import { Moon, Sun } from 'lucide-react'
import { Link } from '@/app/router'
import { BRAND } from '@/config/brand'
import { NetworkAqueduct } from '@/features/dashboard/NetworkAqueduct'
import { InstallButton } from './InstallButton'
import { ROADMAP } from '@/features/roadmap/texts'
import { privacyTitle } from '@/features/privacy'
import { useI18n } from '@/lib/i18n'
import { useTheme } from '@/lib/theme'
import { LanguageSwitcher } from '@/ui/LanguageSwitcher'

/** The front page: the aqueduct and its networks, and one way in. */
export function Home() {
  const { t, lang } = useI18n()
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
        {/* Gold letters: the gradient paints them and the stacked shadows give them depth. */}
        <h1
          className="display mx-auto bg-clip-text text-center text-5xl font-bold text-transparent sm:text-7xl"
          style={{
            // Leaning back, as if the top of the word were farther away.
            transform: 'perspective(320px) rotateX(22deg)',
            backgroundImage: 'linear-gradient(180deg, #fff3b0 0%, #f5c542 40%, #b8860b 62%, #ffe58a 100%)',
            filter: 'drop-shadow(0 1px 0 #9a6f0a) drop-shadow(0 2px 0 #7d5907) drop-shadow(0 3px 0 #5f4305) drop-shadow(0 6px 8px rgba(0,0,0,.45))',
          }}
        >
          {BRAND.name}
        </h1>
        <NetworkAqueduct />
        <Link to="/dashboard" className="btn-primary mx-auto inline-flex min-h-12 items-center rounded-full px-10 text-base font-semibold">
          {t('Enter')}
        </Link>
        <InstallButton />
        <Link to="/roadmap" className="mx-auto min-h-11 text-sm font-semibold underline underline-offset-4" style={{ color: 'var(--accent)' }}>
          {ROADMAP[lang].title}
        </Link>
        <Link to="/privacy" className="mx-auto text-xs underline underline-offset-4" style={{ color: 'var(--muted)' }}>
          {privacyTitle(lang)}
        </Link>
      </main>
    </div>
  )
}
