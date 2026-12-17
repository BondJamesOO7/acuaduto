import type { ActivityItem } from './wallet.js'

/**
 * Activity Intelligence: a deterministic reading of one activity row. It never changes the data; it only names what the
 * row most likely is, and says what that name rests on.
 *
 * Facts come from the indexer (hash, addresses, value, status, method name, transfer events). The type below is an
 * interpretation of those facts:
 *  - sent / received / self: derived from the from and to addresses of a transfer the indexer reports. Not a guess.
 *  - approval, bet, create-market: inferred ONLY from the exact method name the indexer decoded ("approve", "bet",
 *    "createMarket"). Meridian does not read the contract, so a contract that happens to use the same name is read the same way.
 *  - contract-interaction: a call to a contract with any other (or no) decoded method. Nothing more is claimed.
 *  - unidentified: the row does not carry enough data to say anything.
 */
export type ActivityType = 'transfer-sent' | 'transfer-received' | 'transfer-self' | 'approval' | 'bet' | 'create-market' | 'contract-interaction' | 'contract-creation' | 'unidentified'

export type InterpretationBasis = 'native-value' | 'token-transfer-event' | 'method-name' | 'contract-call' | 'contract-creation' | 'none'

export interface Interpretation {
  type: ActivityType
  basis: InterpretationBasis
  /** True when the type rests on a method name and not on the transfer itself. The screen says so. */
  inferred: boolean
  /** The method name the interpretation used, when it did. */
  method: string | null
}

/** Exact method names (case sensitive) that Meridian reads as a specific action. Everything else stays a plain contract interaction. */
export const METHOD_TYPES: Readonly<Record<string, ActivityType>> = {
  approve: 'approval',
  bet: 'bet',
  createMarket: 'create-market',
}

export function interpretActivity(item: Pick<ActivityItem, 'kind' | 'direction' | 'method'>): Interpretation {
  if (item.kind === 'contract-creation') return { type: 'contract-creation', basis: 'contract-creation', inferred: false, method: null }
  if (item.kind === 'native-transfer' || item.kind === 'token-transfer') {
    const type = item.direction === 'outgoing' ? 'transfer-sent' : item.direction === 'incoming' ? 'transfer-received' : item.direction === 'self' ? 'transfer-self' : 'unidentified'
    return { type, basis: type === 'unidentified' ? 'none' : item.kind === 'token-transfer' ? 'token-transfer-event' : 'native-value', inferred: false, method: null }
  }
  if (item.kind === 'contract-call') {
    const named = item.method ? (Object.prototype.hasOwnProperty.call(METHOD_TYPES, item.method) ? METHOD_TYPES[item.method] : undefined) : undefined
    if (named) return { type: named, basis: 'method-name', inferred: true, method: item.method }
    return { type: 'contract-interaction', basis: 'contract-call', inferred: false, method: item.method }
  }
  return { type: 'unidentified', basis: 'none', inferred: false, method: null }
}

/** Every type, in the order used by the filter. */
export const ACTIVITY_TYPES: readonly ActivityType[] = ['transfer-received', 'transfer-sent', 'transfer-self', 'approval', 'bet', 'create-market', 'contract-interaction', 'contract-creation', 'unidentified']
