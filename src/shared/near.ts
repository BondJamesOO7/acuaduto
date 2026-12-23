/**
 * NEAR accounts. An account is a name made of lowercase letters, digits and the separators - _ and . (such as root.near), 2 to 64
 * characters, or an implicit account: 64 hexadecimal characters. Names are case sensitive on the network and always lowercase, so
 * anything with a capital letter is refused rather than changed. The "0x" + 40 hex form that also exists as a NEAR account is an
 * Ethereum-style address; it is a valid NEAR account only when the user chooses NEAR.
 */
const NAME = /^(([a-z\d]+[-_])*[a-z\d]+\.)*([a-z\d]+[-_])*[a-z\d]+$/

export function parseNearAccount(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const v = input.trim()
  if (v.length < 2 || v.length > 64) return null
  if (/^[0-9a-f]{64}$/.test(v)) return v
  return NAME.test(v) ? v : null
}

/** A name that carries a top-level account such as ".near" is clearly NEAR; a plain word could be anything, so it is not guessed. */
export const looksLikeNear = (v: string): boolean => /^[0-9a-f]{64}$/.test(v) || (v.includes('.') && parseNearAccount(v) !== null && /\.(near|tg|aurora|sweat|testnet)$/.test(v))
