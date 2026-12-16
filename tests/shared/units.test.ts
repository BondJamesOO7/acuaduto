import { describe, expect, test } from 'bun:test'
import { formatAmount, parseDecimals, parseRaw, toDecimalString } from '../../src/shared/units'

describe('parseRaw', () => {
  test('accepts digits and bigints', () => {
    expect(parseRaw('0')).toBe(0n)
    expect(parseRaw('123456789012345678901234567890')).toBe(123456789012345678901234567890n)
    expect(parseRaw(5n)).toBe(5n)
  })
  test.each(['-1', '1.5', '1e18', '0x10', ' 5', '', 'abc'])('rejects %p', (value) => {
    expect(parseRaw(value)).toBeNull()
  })
  test('rejects negative bigints, non strings and absurdly long numbers', () => {
    expect(parseRaw(-1n)).toBeNull()
    expect(parseRaw(5)).toBeNull()
    expect(parseRaw(null)).toBeNull()
    expect(parseRaw('9'.repeat(81))).toBeNull()
  })
})

describe('parseDecimals', () => {
  test('accepts integers from 0 to 36, as numbers or digit strings', () => {
    expect(parseDecimals('18')).toBe(18)
    expect(parseDecimals(6)).toBe(6)
    expect(parseDecimals('0')).toBe(0)
  })
  test.each(['-1', '37', '6.5', 'abc', '', null, undefined, 7.2, -3, '99'])('rejects %p', (value) => {
    expect(parseDecimals(value)).toBeNull()
  })
})

describe('toDecimalString (exact, integer arithmetic)', () => {
  test('one wei', () => expect(toDecimalString(1n, 18)).toBe('0.000000000000000001'))
  test('one and a half', () => expect(toDecimalString(1_500_000_000_000_000_000n, 18)).toBe('1.5'))
  test('whole numbers have no decimal point', () => expect(toDecimalString(2_000_000n, 6)).toBe('2'))
  test('zero decimals', () => expect(toDecimalString(42n, 0)).toBe('42'))
  test('values above 2^53 stay exact', () => {
    expect(toDecimalString(123456789012345678901234567890n, 18)).toBe('123456789012.34567890123456789')
    expect(toDecimalString(9007199254740993n, 0)).toBe('9007199254740993')
  })
})

describe('formatAmount', () => {
  test('cuts, never rounds up', () => {
    expect(formatAmount('1999999900000000000', 18)).toBe('1.999999')
  })
  test('groups the whole part', () => {
    expect(formatAmount('1234567890000000000000', 18)).toBe('1,234.56789')
  })
  test('a tiny non zero amount is never shown as zero', () => {
    expect(formatAmount('1', 18)).toBe('<0.000001')
    expect(formatAmount('1000000000000', 18)).toBe('0.000001')
  })
  test('zero reads 0', () => expect(formatAmount('0', 18)).toBe('0'))
  test('follows the locale separators', () => {
    expect(formatAmount('1234500000000000000000', 18, { locale: 'pt-BR' })).toBe('1.234,5')
  })
  test('is exact beyond the float range', () => {
    expect(formatAmount('123456789012345678901234567890', 18, { maxFraction: 18 })).toBe('123,456,789,012.34567890123456789')
  })
  test('token with 6 decimals', () => expect(formatAmount('20000000', 6)).toBe('20'))
  test('invalid input gives an empty string, not a wrong number', () => {
    expect(formatAmount('abc', 18)).toBe('')
    expect(formatAmount('5', 99)).toBe('')
  })
})
