import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ConnectKitProvider } from 'connectkit'
import { Toaster } from 'sonner'
import { useI18n } from './i18n'

export type Theme = 'dark' | 'light'

const STORAGE_KEY = 'meridian-theme'

function readInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage can be blocked inside embedded frames; fall back to the system setting.
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

interface ThemeContextValue {
  theme: Theme
  toggle: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(readInitialTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const toggle = useCallback(() => {
    setTheme((current) => {
      const next: Theme = current === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem(STORAGE_KEY, next)
      } catch {
        // Ignore: the choice still applies for this visit.
      }
      return next
    })
  }, [])

  const value = useMemo(() => ({ theme, toggle }), [theme, toggle])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}

/** ConnectKit modal that follows the app theme. */
export function ThemedConnectKit({ children }: { children: ReactNode }) {
  const { theme } = useTheme()
  const { lang } = useI18n()
  const language = lang === 'pt' ? 'pt-BR' : lang === 'es' ? 'es-ES' : lang === 'zh' ? 'zh-CN' : 'en-US'
  return (
    <ConnectKitProvider mode={theme} options={{ language }}>
      {children}
    </ConnectKitProvider>
  )
}

/** Toasts that follow the app theme. */
export function ThemedToaster() {
  const { theme } = useTheme()
  return <Toaster position="top-center" theme={theme} />
}
