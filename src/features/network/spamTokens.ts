import { useState } from 'react'

const KEY = 'acuaduto:spam-tokens'

function load(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(stored) ? stored.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Tokens the person marked as spam, kept in this browser only. */
export function useSpamTokens() {
  const [marked, setMarked] = useState(load)
  const toggle = (id: string) => {
    const next = marked.includes(id) ? marked.filter((x) => x !== id) : [...marked, id]
    setMarked(next)
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // The browser refused to store it: the choice lasts until the page is closed.
    }
  }
  return { marked, toggle }
}
