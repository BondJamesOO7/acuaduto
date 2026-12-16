import { getAddress, isAddress } from 'viem'

export type Address = `0x${string}`

/**
 * Parses a wallet address from untrusted input. Accepts exactly "0x" plus 40 hex characters. An all lower case or all upper
 * case address is accepted; a mixed case address must carry a valid EIP-55 checksum. Returns the checksummed address, or null.
 */
export function parseAddress(input: unknown): Address | null {
  if (typeof input !== 'string') return null
  const value = input.trim()
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) return null
  if (!isAddress(value, { strict: true })) return null
  return getAddress(value)
}

/** Case insensitive comparison. Null and undefined never match. */
export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase()
}

/** 0x1234...abcd */
export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}...${address.slice(-4)}` : address
}
