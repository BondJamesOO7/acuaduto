import { useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { useT } from '@/lib/i18n'
import type { SectionError } from '@/shared/wallet'
import { ERROR_TEXT_KEYS, safeExplorerUrl } from './format'

/** A section that could not be loaded, in words a person understands. */
export function SectionProblem({ error }: { error: SectionError }) {
  const t = useT()
  return (
    <p role="alert" className="rounded-xl px-3 py-2 text-sm" style={{ background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid var(--danger-border)' }}>
      {t(ERROR_TEXT_KEYS[error.code])}
    </p>
  )
}

/** A neutral notice: something to know about the data on screen. */
export function Notice({ children, tone = 'info' }: { children: React.ReactNode; tone?: 'info' | 'warning' }) {
  return (
    <p role="status" className="rounded-2xl px-4 py-3 text-sm" style={tone === 'warning' ? { background: 'var(--danger-bg)', color: 'var(--ink-2)', border: '1px solid var(--danger-border)' } : { background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
      {children}
    </p>
  )
}

const ICON_BUTTON = 'inline-flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-[var(--hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

export function ExplorerLink({ url, label }: { url: string | null; label: string }) {
  const safe = url ? safeExplorerUrl(url) : null
  if (!safe) return null
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" aria-label={label} title={label} className={ICON_BUTTON} style={{ color: 'var(--subtle)' }}>
      <ExternalLink className="size-4" aria-hidden="true" />
    </a>
  )
}

/** Copies a value (an address or a hash) to the clipboard and says so. Does nothing if the browser refuses. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const t = useT()
  const [done, setDone] = useState(false)
  const copy = () => {
    void navigator.clipboard
      ?.writeText(value)
      .then(() => {
        setDone(true)
        setTimeout(() => setDone(false), 1500)
      })
      .catch(() => undefined)
  }
  return (
    <button type="button" onClick={copy} aria-label={done ? t('Copied') : label} title={done ? t('Copied') : label} className={ICON_BUTTON} style={{ color: done ? 'var(--success)' : 'var(--subtle)' }}>
      {done ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
      <span className="sr-only" role="status">{done ? t('Copied') : ''}</span>
    </button>
  )
}
