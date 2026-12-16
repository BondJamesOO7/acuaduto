/**
 * Exact amounts. A raw blockchain quantity is a bigint (or a string of digits) and is never turned into a float: every
 * step below is integer arithmetic. Only the final text is meant for people.
 */

const MAX_DIGITS = 80

/** A string of decimal digits (no sign, no decimals, no separators) of reasonable length, as a bigint. Null otherwise. */
export function parseRaw(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value >= 0n ? value : null
  if (typeof value !== 'string' || !/^\d+$/.test(value) || value.length > MAX_DIGITS) return null
  return BigInt(value)
}

/** Token decimals as an integer from 0 to 36, or null when the provider sent something else (missing, negative, fractional, huge). */
export function parseDecimals(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,2}$/.test(value) ? Number(value) : NaN
  return Number.isInteger(n) && n >= 0 && n <= 36 ? n : null
}

export interface FormatOptions {
  /** BCP 47 tag. Decides the decimal and grouping separators. Default "en". */
  locale?: string
  /** Digits kept after the decimal point. The rest is cut off (never rounded up). Default 6. */
  maxFraction?: number
}

/** The plain decimal text of raw / 10^decimals, with no grouping and no trailing zeros, for example "1.5". Exact. */
export function toDecimalString(raw: bigint, decimals: number): string {
  if (decimals === 0) return raw.toString()
  const base = 10n ** BigInt(decimals)
  const whole = raw / base
  const fraction = (raw % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return fraction ? `${whole}.${fraction}` : whole.toString()
}

/**
 * Text for people: grouped whole part, decimal part cut to maxFraction digits (truncated, never rounded). A non zero amount
 * that is smaller than the last shown digit reads "<0.000001" so it is never shown as zero.
 */
export function formatAmount(rawInput: string | bigint, decimals: number, options: FormatOptions = {}): string {
  const raw = parseRaw(rawInput)
  const d = parseDecimals(decimals)
  if (raw === null || d === null) return ''
  const locale = options.locale ?? 'en'
  const maxFraction = Math.max(0, Math.min(options.maxFraction ?? 6, 18))
  const parts = new Intl.NumberFormat(locale).formatToParts(1000.5)
  const group = parts.find((p) => p.type === 'group')?.value ?? ','
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.'

  const text = toDecimalString(raw, d)
  const [whole, fraction = ''] = text.split('.')
  const shown = fraction.slice(0, maxFraction).replace(/0+$/, '')
  if (raw > 0n && whole === '0' && shown === '' && maxFraction > 0) return `<0${decimal}${'0'.repeat(maxFraction - 1)}1`
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, group)
  return shown ? `${groupedWhole}${decimal}${shown}` : groupedWhole
}
