import { parseAddress, type Address } from '../../src/shared/address.js'
import { SUPPORTED_CHAIN } from '../../src/shared/wallet.js'
import { decodeActivityCursor, decodeTokensCursor } from './cursor.js'
import { EngineError } from './errors.js'

export type RawQuery = Record<string, string | string[] | undefined>

export interface WalletQuery {
  address: Address
  refresh: boolean
  cursor?: string
}

export interface QueryRules {
  /** Whether the endpoint accepts a cursor, and of which kind. */
  cursor?: 'tokens' | 'activity'
}

function single(query: RawQuery, name: string): string | undefined {
  const value = query[name]
  if (Array.isArray(value)) throw new EngineError('invalid_parameter')
  return value
}

/**
 * Validates the query string of a wallet endpoint. Only `address`, `chain` (or `chainId`), `refresh` and, where allowed,
 * `cursor` exist. Anything else is refused, repeated parameters are refused, and only Base Sepolia is accepted.
 */
export function parseWalletQuery(query: RawQuery, rules: QueryRules = {}): WalletQuery {
  const allowed = new Set(['address', 'chain', 'chainId', 'refresh', ...(rules.cursor ? ['cursor'] : [])])
  for (const name of Object.keys(query)) if (!allowed.has(name)) throw new EngineError('invalid_parameter')

  const address = parseAddress(single(query, 'address'))
  if (!address) throw new EngineError('invalid_address')

  const chain = single(query, 'chain')?.trim().toLowerCase()
  const chainId = single(query, 'chainId')?.trim()
  if (chain !== undefined && chain !== SUPPORTED_CHAIN.key) throw new EngineError('unsupported_chain')
  if (chainId !== undefined && chainId !== String(SUPPORTED_CHAIN.id)) throw new EngineError('unsupported_chain')

  const refreshText = single(query, 'refresh')
  if (refreshText !== undefined && !['1', 'true', '0', 'false'].includes(refreshText)) throw new EngineError('invalid_parameter')

  const cursor = single(query, 'cursor')
  if (cursor !== undefined) {
    // Decoding validates it. The value itself is passed on only after that.
    if (rules.cursor === 'tokens') decodeTokensCursor(cursor)
    else decodeActivityCursor(cursor)
  }
  return { address, refresh: refreshText === '1' || refreshText === 'true', cursor }
}
