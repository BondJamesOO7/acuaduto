import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent, type ReactNode } from 'react'

/**
 * A small router on the History API. The URL is the source of truth: the page shown, refresh, back and forward all follow it.
 * It has no dependencies. Links are real anchors, so they can be opened in a new tab and read by search engines and assistive tech.
 */
const EVENT = 'meridian:navigate'

export function normalizePath(path: string): string {
  const clean = path.split(/[?#]/)[0] || '/'
  const trimmed = clean.length > 1 ? clean.replace(/\/+$/, '') : clean
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('popstate', listener)
  window.addEventListener(EVENT, listener)
  return () => {
    window.removeEventListener('popstate', listener)
    window.removeEventListener(EVENT, listener)
  }
}

/** The current path, kept in sync with the address bar. */
export function usePath(): string {
  return useSyncExternalStore(subscribe, () => normalizePath(window.location.pathname), () => '/')
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  const target = normalizePath(to)
  if (target === normalizePath(window.location.pathname) && !to.includes('?')) return
  if (options.replace) window.history.replaceState(null, '', target)
  else window.history.pushState(null, '', target)
  window.dispatchEvent(new Event(EVENT))
  window.scrollTo({ top: 0 })
}

/** A link inside the app. A plain click navigates without reloading; modified clicks keep the browser's behavior. */
export function Link({ to, children, onClick, ...rest }: { to: string; children: ReactNode } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  const handle = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event)
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || rest.target === '_blank') return
    event.preventDefault()
    navigate(to)
  }
  return (
    <a href={to} onClick={handle} {...rest}>
      {children}
    </a>
  )
}

/** Sends the visitor to another path as soon as this renders (used for the "/" redirect). */
export function Redirect({ to }: { to: string }) {
  useEffect(() => navigate(to, { replace: true }), [to])
  return null
}
