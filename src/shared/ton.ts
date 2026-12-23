/**
 * TON addresses. A wallet is written in two ways: the "friendly" form (48 characters of base64, such as UQ... or EQ...), which
 * carries a flag byte, the workchain, the 32-byte account hash and a CRC-16, and the "raw" form (0:hex). Both name the same
 * account, so the identity of an account is its workchain and hash. The one form kept here is the friendly, non-bounceable,
 * URL-safe form (UQ...): it is what wallets show, and two spellings of one account can never become two entries.
 * Test-network addresses (flag 0x80) are refused: the product reads TON mainnet only.
 */

/** CRC-16/XMODEM, the checksum of a friendly address. */
export function crc16(bytes: Uint8Array): number {
  let crc = 0
  for (const b of bytes) {
    crc ^= b << 8
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc
}

export interface TonAccount {
  /** 0 (basechain) or -1 (masterchain). */
  workchain: 0 | -1
  /** The 32-byte account hash, as 64 lowercase hex characters. */
  hash: string
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')

// This module runs in the browser too, where there is no Buffer (and none to rely on at load time): base64 is done by hand.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** 48 characters of base64 or base64url to 36 bytes; null if a character is not base64. */
function fromBase64(text: string): Uint8Array | null {
  const out: number[] = []
  let acc = 0
  let bits = 0
  for (const ch of text) {
    const v = B64.indexOf(ch === '+' ? '-' : ch === '/' ? '_' : ch)
    if (v < 0) return null
    acc = (acc << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((acc >> bits) & 0xff)
    }
  }
  return Uint8Array.from(out)
}

function toBase64Url(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    out += (B64[(n >> 18) & 63] ?? '') + (B64[(n >> 12) & 63] ?? '') + (i + 1 < bytes.length ? (B64[(n >> 6) & 63] ?? '') : '') + (i + 2 < bytes.length ? (B64[n & 63] ?? '') : '')
  }
  return out
}

/** Reads a friendly or raw TON address. Returns null when the shape, the flag or the checksum is wrong. */
export function parseTonAccount(input: unknown): TonAccount | null {
  if (typeof input !== 'string') return null
  const v = input.trim()
  const raw = /^(-1|0):([0-9a-fA-F]{64})$/.exec(v)
  if (raw) return { workchain: raw[1] === '-1' ? -1 : 0, hash: (raw[2] ?? '').toLowerCase() }
  if (!/^[A-Za-z0-9_\-+/]{48}$/.test(v)) return null
  const bytes = fromBase64(v)
  if (!bytes || bytes.length !== 36) return null
  const body = bytes.subarray(0, 34)
  if (crc16(body) !== ((bytes[34] ?? 0) << 8 | (bytes[35] ?? 0))) return null
  const tag = bytes[0] ?? 0
  // 0x11 bounceable, 0x51 non-bounceable; 0x80 added means test network.
  if (tag !== 0x11 && tag !== 0x51) return null
  const wc = bytes[1]
  if (wc !== 0x00 && wc !== 0xff) return null
  return { workchain: wc === 0xff ? -1 : 0, hash: hex(bytes.subarray(2, 34)) }
}

/** The friendly, non-bounceable, URL-safe form (UQ...) of an account. */
export function friendlyTon(a: TonAccount): string {
  const body = new Uint8Array(34)
  body[0] = 0x51
  body[1] = a.workchain === -1 ? 0xff : 0x00
  for (let i = 0; i < 32; i++) body[2 + i] = parseInt(a.hash.slice(i * 2, i * 2 + 2), 16)
  const crc = crc16(body)
  const all = new Uint8Array(36)
  all.set(body)
  all[34] = crc >> 8
  all[35] = crc & 0xff
  return toBase64Url(all)
}

export const rawTon = (a: TonAccount): string => `${a.workchain}:${a.hash}`

/** The address as kept by the product: friendly, non-bounceable, or null when it is not a valid mainnet TON address. */
export function parseTonAddress(input: unknown): string | null {
  const a = parseTonAccount(input)
  return a ? friendlyTon(a) : null
}
