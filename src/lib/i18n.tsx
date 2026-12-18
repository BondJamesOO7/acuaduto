import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { translations } from './translations'

/** The languages of the app, in three groups of five. Arabic and Urdu read right to left. */
export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN', tag: 'en', dir: 'ltr', group: 'west' },
  { code: 'pt', label: 'Português', short: 'PT', tag: 'pt-BR', dir: 'ltr', group: 'west' },
  { code: 'es', label: 'Español', short: 'ES', tag: 'es', dir: 'ltr', group: 'west' },
  { code: 'fr', label: 'Français', short: 'FR', tag: 'fr', dir: 'ltr', group: 'west' },
  { code: 'it', label: 'Italiano', short: 'IT', tag: 'it', dir: 'ltr', group: 'west' },
  { code: 'el', label: 'Ελληνικά', short: 'EL', tag: 'el', dir: 'ltr', group: 'emea' },
  { code: 'tr', label: 'Türkçe', short: 'TR', tag: 'tr', dir: 'ltr', group: 'emea' },
  { code: 'ar', label: 'العربية', short: 'AR', tag: 'ar', dir: 'rtl', group: 'emea' },
  { code: 'ur', label: 'اردو', short: 'UR', tag: 'ur', dir: 'rtl', group: 'emea' },
  { code: 'sw', label: 'Kiswahili', short: 'SW', tag: 'sw', dir: 'ltr', group: 'emea' },
  { code: 'zh', label: '中文', short: '中文', tag: 'zh-CN', dir: 'ltr', group: 'asia' },
  { code: 'ko', label: '한국어', short: 'KO', tag: 'ko', dir: 'ltr', group: 'asia' },
  { code: 'hi', label: 'हिन्दी', short: 'HI', tag: 'hi', dir: 'ltr', group: 'asia' },
  { code: 'bn', label: 'বাংলা', short: 'BN', tag: 'bn', dir: 'ltr', group: 'asia' },
  { code: 'vi', label: 'Tiếng Việt', short: 'VI', tag: 'vi', dir: 'ltr', group: 'asia' },
] as const


export type Lang = (typeof LANGUAGES)[number]['code']

const STORAGE_KEY = 'meridian-lang'
let currentLang: Lang = 'en'

function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    const known = LANGUAGES.find((l) => l.code === saved)
    if (known) return known.code
  } catch {
    // storage unavailable, use the default language
  }
  return 'en'
}

currentLang = detectLang()

function fill(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text
  return text.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match))
}

/** Translate an English UI string. Unknown strings fall back to English. Works outside React too. */
export function tr(text: string, vars?: Record<string, string | number>): string {
  const table = currentLang === 'en' ? undefined : translations[currentLang]
  return fill(table?.[text] ?? text, vars)
}

/** Translate into a given language, whatever the interface language is (used for answers in the language of a question). */
export function trIn(lang: Lang, text: string, vars?: Record<string, string | number>): string {
  const table = lang === 'en' ? undefined : translations[lang]
  return fill(table?.[text] ?? text, vars)
}

export function getLang(): Lang {
  return currentLang
}

/** BCP 47 tag for Intl formatting. */
export function localeTag(lang: Lang): string {
  return LANGUAGES.find((l) => l.code === lang)?.tag ?? 'en'
}

interface I18nValue {
  lang: Lang
  setLang: (lang: Lang) => void
  t: typeof tr
}

const I18nContext = createContext<I18nValue | null>(null)

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(currentLang)

  const setLang = useCallback((next: Lang) => {
    currentLang = next
    setLangState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // the choice just will not be remembered
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = localeTag(lang)
    document.documentElement.dir = LANGUAGES.find((l) => l.code === lang)?.dir ?? 'ltr'
  }, [lang])

  const value = useMemo<I18nValue>(() => ({ lang, setLang, t: tr }), [lang, setLang])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider')
  return ctx
}

/** Marks a string for translation without translating it yet (used in constant tables, translate with t() when rendering). */
export const T = (text: string): string => text

/** The language menu shows the languages in three groups of five. */
export const LANGUAGE_GROUPS = [
  { id: 'west', title: T('Americas and Europe') },
  { id: 'emea', title: T('Europe, Middle East and Africa') },
  { id: 'asia', title: T('Asia') },
] as const

/** Returns the translate function and re-renders the component when the language changes. */
export function useT(): typeof tr {
  return useI18n().t
}
