/**
 * Versioned browser storage for the product's own data. Every collection lives under one key with a version number, so a
 * later change of shape can migrate or discard old data instead of crashing. When data moves to a server, only this file
 * and the services that use it change.
 */
const PREFIX = 'meridian:'

export interface Collection<T> {
  read(): T[]
  write(items: T[]): void
}

export function collection<T>(name: string, version = 1): Collection<T> {
  const key = `${PREFIX}${name}:v${version}`
  return {
    read() {
      try {
        const raw = window.localStorage.getItem(key)
        return raw ? (JSON.parse(raw) as T[]) : []
      } catch {
        return []
      }
    },
    write(items) {
      try {
        window.localStorage.setItem(key, JSON.stringify(items))
      } catch {
        // Storage can be full or blocked. The data then lasts for this visit only.
      }
    },
  }
}
