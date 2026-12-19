import type { ComponentType } from 'react'
import { Alerts } from '@/features/alerts'
import { Assistant } from '@/features/assistant'
import { Dashboard } from '@/features/dashboard'
import { Discover } from '@/features/discover'
import { Networks } from '@/features/networks'
import { Projects } from '@/features/projects'
import { Wallets } from '@/features/wallets'
import { T } from '@/lib/i18n'
import { normalizePath } from './router'

export interface RouteDef {
  path: string
  /** English label, translated with t() where it is shown. */
  label: string
  screen: ComponentType
}

/** Every page of the app. The order is the order of the navigation. */
export const ROUTES: readonly RouteDef[] = [
  { path: '/dashboard', label: T('Dashboard'), screen: Dashboard },
  { path: '/networks', label: T('Networks'), screen: Networks },
  { path: '/wallets', label: T('Wallets'), screen: Wallets },
  { path: '/projects', label: T('Projects'), screen: Projects },
  { path: '/alerts', label: T('Alerts'), screen: Alerts },
  { path: '/discover', label: T('Discover'), screen: Discover },
  { path: '/assistant', label: T('Assistant'), screen: Assistant },
]

/** The page of a path, or undefined when there is none. "/" is handled by a redirect, not here. */
export function matchRoute(path: string): RouteDef | undefined {
  const clean = normalizePath(path)
  // /networks/<network> is a page of the Networks module.
  const module = clean.startsWith('/networks/') ? '/networks' : clean
  return ROUTES.find((r) => r.path === module)
}
