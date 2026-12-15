import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Globe } from 'lucide-react'
import { LANGUAGES, useI18n, type Lang } from '@/lib/i18n'

const FLAGS: Record<Lang, ReactNode> = {
  en: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#B22234" />
      <path d="M0 4h24M0 8h24M0 12h24M0 16h24M0 20h24" stroke="#FFF" strokeWidth="2" />
      <rect width="11" height="13" fill="#3C3B6E" />
    </svg>
  ),
  pt: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#009B3A" />
      <polygon points="12,3 21,12 12,21 3,12" fill="#FEDF00" />
      <circle cx="12" cy="12" r="4.5" fill="#002776" />
    </svg>
  ),
  es: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#AA151B" />
      <rect y="6" width="24" height="12" fill="#F1BF00" />
    </svg>
  ),
  fr: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="8" height="24" fill="#002395" />
      <rect x="8" width="8" height="24" fill="#FFF" />
      <rect x="16" width="8" height="24" fill="#ED2939" />
    </svg>
  ),
  it: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="8" height="24" fill="#009246" />
      <rect x="8" width="8" height="24" fill="#FFF" />
      <rect x="16" width="8" height="24" fill="#CE2B37" />
    </svg>
  ),
  el: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#0D5EAF" />
      <path d="M0 5h24M0 10h24M0 15h24M0 20h24" stroke="#FFF" strokeWidth="2.2" />
      <rect width="10" height="10" fill="#0D5EAF" />
      <path d="M5 0v10M0 5h10" stroke="#FFF" strokeWidth="2.2" />
    </svg>
  ),
  tr: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#E30A17" />
      <circle cx="10.5" cy="12" r="5" fill="#FFF" />
      <circle cx="12" cy="12" r="4" fill="#E30A17" />
      <polygon points="15.5,12 18,13 16.5,11 18,10.5 16,10" fill="#FFF" />
    </svg>
  ),
  ar: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#006C35" />
      <rect x="6" y="10" width="12" height="2" rx="1" fill="#FFF" />
      <rect x="8" y="14" width="8" height="1.5" rx="0.75" fill="#FFF" />
    </svg>
  ),
  ur: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#01411C" />
      <rect width="6" height="24" fill="#FFF" />
      <circle cx="14.5" cy="12" r="4.8" fill="#FFF" />
      <circle cx="15.8" cy="11.2" r="3.9" fill="#01411C" />
    </svg>
  ),
  sw: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="8" fill="#000" />
      <rect y="8" width="24" height="8" fill="#BB0000" />
      <rect y="16" width="24" height="8" fill="#006600" />
      <path d="M0 8h24M0 16h24" stroke="#FFF" strokeWidth="1.2" />
    </svg>
  ),
  zh: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#DE2910" />
      <polygon points="6.5,4.5 7.7,8 4.5,5.9 8.5,5.9 5.3,8" fill="#FFDE00" />
    </svg>
  ),
  ko: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#FFF" />
      <path d="M12 7a5 5 0 0 1 0 10 2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 0 0-5Z" fill="#CD2E3A" />
      <path d="M12 17a5 5 0 0 1 0-10 2.5 2.5 0 0 1 0 5 2.5 2.5 0 0 0 0 5Z" fill="#0047A0" />
    </svg>
  ),
  hi: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="8" fill="#FF9933" />
      <rect y="8" width="24" height="8" fill="#FFF" />
      <rect y="16" width="24" height="8" fill="#138808" />
      <circle cx="12" cy="12" r="2.6" fill="none" stroke="#000080" strokeWidth="1.4" />
    </svg>
  ),
  bn: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#006A4E" />
      <circle cx="11" cy="12" r="5" fill="#F42A41" />
    </svg>
  ),
  vi: (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0 rounded-full">
      <rect width="24" height="24" fill="#DA251D" />
      <polygon points="12,6 13.5,10.5 18.2,10.5 14.4,13.2 15.8,17.7 12,15 8.2,17.7 9.6,13.2 5.8,10.5 10.5,10.5" fill="#FFFF00" />
    </svg>
  ),
}

export function LanguageSwitcher() {
  const { lang, setLang, t } = useI18n()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const current = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0]

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('Language')}
        title={t('Language')}
        className="glass flex min-h-11 items-center gap-2 rounded-full px-3.5 text-sm font-semibold transition-colors hover:bg-[var(--hover)]"
        style={{ color: 'var(--ink)' }}
      >
        {FLAGS[current.code] ?? <Globe className="size-4" />}
        <span>{current.short}</span>
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={t('Language')}
          className="absolute end-0 z-40 mt-2 grid w-[21rem] grid-cols-2 gap-1 rounded-2xl p-2 sm:w-[33rem] sm:grid-cols-3"
          style={{
            background: 'var(--sheet-bg)',
            border: '1px solid var(--border-strong)',
            boxShadow: '0 16px 40px rgba(0,0,0,0.35)',
          }}
        >
          {LANGUAGES.map((l) => {
            const active = l.code === lang
            return (
              <li key={l.code} role="option" aria-selected={active}>
                <button
                  onClick={() => {
                    setLang(l.code)
                    setOpen(false)
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-base font-medium transition-colors hover:bg-[var(--hover)]"
                  style={{
                    color: active ? 'var(--accent)' : 'var(--ink)',
                    background: active ? 'var(--surface-strong)' : 'transparent',
                    fontWeight: active ? 700 : 500,
                  }}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    {FLAGS[l.code]}
                    <span className="truncate">{l.label}</span>
                  </span>
                  {active && <Check className="size-4 shrink-0" style={{ color: 'var(--accent)' }} />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
