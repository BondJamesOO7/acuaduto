import { planetVars } from '@/shared/networkTheme'

const VARS = ['--planet', '--planet-rgb', '--planet-2-rgb', '--accent', '--accent-hover', '--accent-ink'] as const

/**
 * Gives the page the identity of one network, in the dark theme only. In the light theme, and with no network, the page keeps its
 * own colours. Called by the shell from the route, so every screen about a network (its page, an address read on it, an asset on
 * it) takes the same colours.
 */
export function applyPlanet(key: string | null, theme: 'light' | 'dark'): void {
  const root = document.documentElement
  const vars = theme === 'dark' ? planetVars(key) : null
  for (const v of VARS) root.style.removeProperty(v)
  if (!vars || !key) {
    delete root.dataset.planet
    return
  }
  root.dataset.planet = key
  for (const v of VARS) root.style.setProperty(v, vars[v])
}
