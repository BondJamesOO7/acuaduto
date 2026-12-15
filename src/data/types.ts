/**
 * The shapes of the product's own data. They are plain types on purpose: they can be stored in the browser today and in a
 * database later, and the screens only ever see these types.
 */
export type Address = `0x${string}`

/** A wallet the user follows. Following is read only: no key, no signing. */
export interface FollowedWallet {
  id: string
  address: Address
  label: string
  /** Key of the chain registry. */
  chainKey: string
  addedAt: number
}

export interface Project {
  id: string
  name: string
  notes: string
  walletIds: string[]
  tags: string[]
  createdAt: number
  updatedAt: number
}

export type AlertKind = 'balance-change' | 'new-transfer' | 'contract-activity' | 'price-move'

export interface AlertRule {
  id: string
  kind: AlertKind
  walletId?: string
  /** Free form settings of the rule, validated by the module that owns the kind. */
  params: Record<string, string | number | boolean>
  enabled: boolean
  createdAt: number
}

export interface ActivityItem {
  id: string
  chainKey: string
  walletId?: string
  at: number
  title: string
  detail?: string
  /** Explorer or source link, when there is one. */
  url?: string
}

export interface Opportunity {
  id: string
  title: string
  summary: string
  chainKey: string
  source: string
  url?: string
  discoveredAt: number
}
