import { parseAddress, type Address } from '../../../src/shared/address.js'
import { parseDecimals, parseRaw, toDecimalString } from '../../../src/shared/units.js'
import type { TokenFlag, TokenHolding } from '../../../src/shared/wallet.js'
import { sanitizeParams, type CursorParams } from '../cursor.js'
import { EngineError } from '../errors.js'
import { cleanText, httpsUrl, isRecord } from './guards.js'

const SPAM_TEXT = /https?:\/\/|www\.|\.(?:com|io|net|org|xyz|app|top|site|click)\b|t\.me\/|\b(?:claim|airdrop|visit|reward|bonus|voucher)\b/i

export interface TokensPage {
  items: TokenHolding[]
  dropped: number
  next: CursorParams | null
}

/**
 * Turns one page of the indexer's "tokens of an address" answer into holdings. Rows that are not ERC-20, have no valid
 * contract or amount, or repeat a contract are dropped and counted. Zero balances are left out. Metadata is optional: a token
 * without a valid name, symbol or decimals is kept, flagged, and shown without a formatted amount when decimals are unknown.
 */
export function normalizeTokensPage(page: unknown): TokensPage {
  if (!isRecord(page) || !Array.isArray(page.items)) throw new EngineError('provider_bad_response')
  const seen = new Set<string>()
  const items: TokenHolding[] = []
  let dropped = 0
  for (const row of page.items as unknown[]) {
    const holding = normalizeToken(row)
    if (holding === 'skip') continue
    if (!holding || seen.has(holding.contract.toLowerCase())) {
      dropped += 1
      continue
    }
    seen.add(holding.contract.toLowerCase())
    items.push(holding)
  }
  // Tokens that look like spam go last, the rest keep the indexer's order.
  items.sort((a, b) => Number(a.flags.includes('possible-spam')) - Number(b.flags.includes('possible-spam')))
  return { items, dropped, next: page.next_page_params ? sanitizeParams(page.next_page_params) : null }
}

function normalizeToken(row: unknown): TokenHolding | 'skip' | null {
  if (!isRecord(row) || !isRecord(row.token)) return null
  const token = row.token
  if (token.type !== 'ERC-20') return 'skip'
  const contract: Address | null = parseAddress(token.address_hash)
  const raw = parseRaw(row.value)
  if (!contract || raw === null) return null
  if (raw === 0n) return 'skip'
  const decimals = parseDecimals(token.decimals)
  const name = cleanText(token.name, 64)
  const symbol = cleanText(token.symbol, 24)
  const flags: TokenFlag[] = []
  if (!name || !symbol || decimals === null) flags.push('missing-metadata')
  if ((name && SPAM_TEXT.test(name)) || (symbol && SPAM_TEXT.test(symbol)) || (typeof token.reputation === 'string' && token.reputation !== 'ok')) flags.push('possible-spam')
  return {
    standard: 'ERC-20',
    contract,
    name,
    symbol,
    decimals,
    raw: raw.toString(),
    formatted: decimals === null ? null : toDecimalString(raw, decimals),
    logoUrl: httpsUrl(token.icon_url),
    flags,
  }
}
