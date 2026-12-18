import { describe, expect, test } from 'bun:test'
import { EMPTY_PAGES, mergeTokens, ownerKey, pagesFor, withActivityPage, withTokensPage } from '../../src/features/wallets/pages'
import { splitTarget } from '../../src/app/router'
import { activity, token } from '../fixtures/overview'

const A = ownerKey('0xAaaaAaaaAaaaAaaaAaaaAaaaAaaaAaaaAaaaAaaa', 84532)
const B = ownerKey('0xBbbbBbbbBbbbBbbbBbbbBbbbBbbbBbbbBbbbBbbb', 84532)

describe('owner keys', () => {
  test('one key per wallet and network, case insensitive, empty without a wallet', () => {
    expect(ownerKey('0xAbC', 84532)).toBe(ownerKey('0xabc', 84532))
    expect(ownerKey('0xabc', 84532)).not.toBe(ownerKey('0xabc', 8453))
    expect(ownerKey('0xabc', 84532)).not.toBe(ownerKey('0xdef', 84532))
    expect(ownerKey(undefined, 84532)).toBe('')
  })
})

describe('extra pages never leak between wallets, networks or readings', () => {
  const page = { items: [token({ contract: '0x9999999999999999999999999999999999999999' })], dropped: 0, complete: false, nextCursor: 'next' }
  test('pages loaded for wallet A are not shown for wallet B, nor after a new reading', () => {
    const state = withTokensPage(EMPTY_PAGES, A, 'reading-1', page)
    expect(pagesFor(state, A, 'reading-1').tokens).toHaveLength(1)
    expect(pagesFor(state, B, 'reading-1').tokens).toHaveLength(0)
    expect(pagesFor(state, A, 'reading-2').tokens).toHaveLength(0)
    expect(pagesFor(state, ownerKey('0xAaaaAaaaAaaaAaaaAaaaAaaaAaaaAaaaAaaaAaaa', 1), 'reading-1').tokens).toHaveLength(0)
  })
  test('a late answer for the previous wallet cannot overwrite the current wallet', () => {
    let state = withTokensPage(EMPTY_PAGES, B, 'reading-b', { ...page, nextCursor: 'b-next' })
    state = withTokensPage(state, A, 'reading-a', page) // arrives late, for A
    const shownForB = pagesFor(state, B, 'reading-b')
    expect(shownForB.tokens).toHaveLength(0)
    expect(shownForB.tokensCursor).toBeUndefined()
  })
  test('token pages repeat no contract', () => {
    const a = token({ contract: '0x1111111111111111111111111111111111111111' })
    expect(mergeTokens([a], [a, token({ contract: '0x2222222222222222222222222222222222222222' })])).toHaveLength(2)
    expect(mergeTokens([a], [{ ...a, contract: '0x1111111111111111111111111111111111111111' }])).toHaveLength(1)
  })
  test('activity pages add rows without repeating them and keep the cursor', () => {
    const one = activity({ id: 'x', hash: 'x', timestamp: '2026-12-16T10:00:00.000Z' })
    const two = activity({ id: 'y', hash: 'y', timestamp: '2026-12-16T09:00:00.000Z' })
    let state = withActivityPage(EMPTY_PAGES, A, 's', { items: [one], dropped: 0, complete: false, nextCursor: 'c1', warnings: [] })
    state = withActivityPage(state, A, 's', { items: [one, two], dropped: 0, complete: false, nextCursor: null, warnings: [] })
    expect(state.activity.map((i) => i.id)).toEqual(['x', 'y'])
    expect(state.activityCursor).toBeNull()
  })
})

describe('router anchors', () => {
  test('splits a path from its query string and its anchor', () => {
    expect(splitTarget('/wallets?finding=a%20b&q=0x1#activity')).toEqual({ path: '/wallets', search: '?finding=a%20b&q=0x1', hash: 'activity' })
    expect(splitTarget('/wallets#activity')).toEqual({ path: '/wallets', search: '', hash: 'activity' })
    expect(splitTarget('/wallets/')).toEqual({ path: '/wallets', search: '', hash: '' })
    expect(splitTarget('/dashboard?x=1#top')).toEqual({ path: '/dashboard', search: '?x=1', hash: 'top' })
  })
})
