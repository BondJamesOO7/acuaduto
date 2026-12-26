import type { PriceQuote } from './portfolioData.js'
import { classifyToken } from './tokenRisk.js'

/** Quotes below this confidence are not used, as in the portfolio total. */
const MIN_CONFIDENCE = 0.8
/** Networks whose tokens the price source does not cover. */
const NO_TOKEN_PRICE = new Set(['cardano', 'arc', 'robinhood-chain'])

export interface OrderableToken {
  id: string
  symbol: string | null
  name: string | null
  raw: string
  decimals: number | null
}

export function tokenValue(token: OrderableToken, quote: PriceQuote | undefined): number | null {
  if (!quote || token.decimals === null) return null
  if (quote.confidence !== null && quote.confidence < MIN_CONFIDENCE) return null
  const value = (Number(token.raw) / 10 ** token.decimals) * quote.usd
  return Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Known tokens first, then priced ones, each by value in US dollars (never by quantity, which the sender of a scam chooses).
 * Suspects and tokens marked as spam are always apart. Without prices (`quotes` null) nothing is hidden for lacking one.
 */
export function orderTokens<T extends OrderableToken>(
  network: string,
  tokens: readonly T[],
  quotes: Record<string, PriceQuote> | null,
  isMarked: (token: T) => boolean,
) {
  const main: { token: T; known: boolean; value: number | null }[] = []
  const unverified: T[] = []
  const suspects: T[] = []
  const marked: T[] = []
  for (const token of tokens) {
    const { kind } = classifyToken(network, token)
    const value = tokenValue(token, quotes?.[token.id])
    if (isMarked(token)) marked.push(token)
    else if (kind === 'suspect') suspects.push(token)
    else if (kind === 'unverified' && value === null && quotes !== null && !NO_TOKEN_PRICE.has(network)) unverified.push(token)
    else main.push({ token, known: kind === 'known', value })
  }
  main.sort((a, b) => Number(b.known) - Number(a.known) || (b.value ?? 0) - (a.value ?? 0))
  return { main: main.map((item) => item.token), unverified, suspects, marked }
}
