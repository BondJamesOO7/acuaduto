/**
 * Warning signs in what a token says about itself (name and symbol, both chosen by its creator).
 * These are fixed rules, not proof: a token with no sign is NOT shown to be safe, and a real project can match one.
 */
import { CURATED_TOKENS } from './curatedTokens.js'

export type TokenWarning = 'link' | 'contact' | 'lure' | 'lookalike' | 'copy'

const RULES: readonly [TokenWarning, (text: string) => boolean][] = [
  ['link', (x) => /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|org|net|io|xyz|vip|ly|app|site|top|cc|gg|pro|info|live|me)\b/i.test(x)],
  ['contact', (x) => /\btelegram\b|(^|\s)@\w{4,}/i.test(x)],
  ['lure', (x) => /\b(claim|airdrop|rewards?|voucher|redeem|visit|bonus|ticket)\b/i.test(x)],
  // Latin letters mixed with Greek or Cyrillic ones in the same word, used to imitate a known name.
  ['lookalike', (x) => x.split(/\s+/).some((w) => /[a-z]/i.test(w) && /[\u0370-\u03ff\u0400-\u04ff]/.test(w))],
]

export function tokenWarnings(token: { symbol: string | null; name: string | null }): TokenWarning[] {
  const texts = [token.symbol, token.name].filter((x): x is string => Boolean(x))
  return RULES.filter(([, matches]) => texts.some(matches)).map(([warning]) => warning)
}

export type TokenClass = 'known' | 'suspect' | 'unverified'

/** Ethereum contracts of widely used tokens. Only used to recognize them on screen. */
const ETHEREUM_KNOWN = [
  { symbol: 'USDC', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
  { symbol: 'USDT', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7' },
  { symbol: 'DAI', address: '0x6B175474E89094C44Da98b954EedeAC495271d0F' },
  { symbol: 'WETH', address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' },
  { symbol: 'WBTC', address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' },
]

const knownOn = (network: string): readonly { symbol: string; address: string }[] | undefined =>
  network === 'ethereum' ? ETHEREUM_KNOWN : CURATED_TOKENS[network]

/** Whether there is a list to compare with: without one, nothing can be told apart as known. */
export const hasKnownList = (network: string): boolean => knownOn(network) !== undefined

/** Automatic class of a token. "unverified" is the answer for everything that cannot be confirmed. */
export function classifyToken(
  network: string,
  token: { id: string; symbol: string | null; name: string | null },
): { kind: TokenClass; warnings: TokenWarning[] } {
  const known = knownOn(network) ?? []
  const id = token.id.toLowerCase()
  if (known.some((item) => item.address.toLowerCase() === id)) return { kind: 'known', warnings: [] }
  const warnings = tokenWarnings(token)
  const symbol = token.symbol?.trim().toUpperCase()
  // The same symbol as a known token (or as the coin ETH), at another address.
  if (known.length > 0 && symbol && (symbol === 'ETH' || known.some((item) => item.symbol.toUpperCase() === symbol))) {
    warnings.push('copy')
  }
  return { kind: warnings.length > 0 ? 'suspect' : 'unverified', warnings }
}
