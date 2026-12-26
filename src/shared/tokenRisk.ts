/**
 * Warning signs in what a token says about itself (name and symbol, both chosen by its creator).
 * These are fixed rules, not proof: a token with no sign is NOT shown to be safe, and a real project can match one.
 */
export type TokenWarning = 'link' | 'contact' | 'lure' | 'lookalike'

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
