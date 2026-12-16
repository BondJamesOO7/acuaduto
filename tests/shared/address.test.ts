import { describe, expect, test } from 'bun:test'
import { parseAddress, sameAddress, shortAddress } from '../../src/shared/address'

const LOWER = '0xfaec9cdc3ef75713b48f46057b98ba04885e3391'
const CHECKSUM = '0xFaEc9cDC3Ef75713b48f46057B98BA04885e3391'

describe('parseAddress', () => {
  test('accepts a lower case address and returns it checksummed', () => {
    expect(parseAddress(LOWER)).toBe(CHECKSUM)
  })
  test('accepts a correctly checksummed address', () => {
    expect(parseAddress(CHECKSUM)).toBe(CHECKSUM)
  })
  test('rejects a mixed case address with a wrong checksum', () => {
    expect(parseAddress('0xFaEc9cDC3Ef75713b48f46057B98BA04885e3391'.replace('FaEc', 'faEC'))).toBeNull()
  })
  test('trims spaces around the address', () => {
    expect(parseAddress(`  ${LOWER}\n`)).toBe(CHECKSUM)
  })
  test.each([
    ['too short', '0x1234'],
    ['too long', `${LOWER}00`],
    ['not hex', `0x${'g'.repeat(40)}`],
    ['no prefix', LOWER.slice(2)],
    ['empty', ''],
    ['a url', 'https://example.com/0xfaec9cdc3ef75713b48f46057b98ba04885e3391'],
  ])('rejects %s', (_name, value) => {
    expect(parseAddress(value)).toBeNull()
  })
  test('rejects values that are not strings', () => {
    for (const value of [undefined, null, 5, {}, [LOWER]]) expect(parseAddress(value)).toBeNull()
  })
})

describe('sameAddress and shortAddress', () => {
  test('compares without regard to case and never matches empty values', () => {
    expect(sameAddress(LOWER, CHECKSUM)).toBe(true)
    expect(sameAddress(LOWER, null)).toBe(false)
    expect(sameAddress(undefined, undefined)).toBe(false)
  })
  test('shortens the middle', () => {
    expect(shortAddress(CHECKSUM)).toBe('0xFaEc...3391')
  })
})
