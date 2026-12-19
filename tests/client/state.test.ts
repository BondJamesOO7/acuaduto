import { describe, expect, test } from 'bun:test'
import { matchRoute, ROUTES } from '../../src/app/routes'
import { normalizePath } from '../../src/app/router'
import { deriveViewState, failedSections, isPartial, type QueryLike } from '../../src/features/wallets/state'
import { networkStateOf } from '../../src/lib/wallet'
import { appendActivity } from '../../src/shared/activity'
import { activity, fail, ok, overview } from '../fixtures/overview'

const idle: QueryLike = { isPending: true, isError: false, isFetching: false, data: undefined, error: null }

describe('networkStateOf', () => {
  test('none, unknown, supported, unsupported', () => {
    expect(networkStateOf(false, undefined)).toBe('none')
    expect(networkStateOf(false, 84532)).toBe('none')
    expect(networkStateOf(true, undefined)).toBe('unknown')
    expect(networkStateOf(true, 84532)).toBe('supported')
    expect(networkStateOf(true, 8453)).toBe('unsupported')
    expect(networkStateOf(true, 1)).toBe('unsupported')
  })
})

describe('deriveViewState', () => {
  test('a disconnected wallet never loads data', () => {
    expect(deriveViewState({ network: 'none', query: idle })).toEqual({ kind: 'disconnected' })
  })
  test('an unsupported network wins over any data', () => {
    expect(deriveViewState({ network: 'unsupported', chainId: 8453, query: { ...idle, data: overview() } })).toEqual({ kind: 'unsupported-network', chainId: 8453 })
  })
  test('loading until the first answer', () => {
    expect(deriveViewState({ network: 'supported', query: idle })).toEqual({ kind: 'loading' })
  })
  test('an API error without data is an error state with its code', () => {
    const query: QueryLike = { ...idle, isPending: false, isError: true, error: Object.assign(new Error('x'), { code: 'provider_timeout' }) }
    expect(deriveViewState({ network: 'supported', query })).toEqual({ kind: 'error', code: 'provider_timeout' })
    expect(deriveViewState({ network: 'supported', query: { ...query, error: new Error('plain') } })).toEqual({ kind: 'error', code: 'unknown' })
  })
  test('data is ready, and a background refetch is "refreshing", not "loading"', () => {
    const data = overview()
    expect(deriveViewState({ network: 'supported', query: { ...idle, isPending: false, data } })).toEqual({ kind: 'ready', overview: data, refreshing: false, stale: false })
    expect(deriveViewState({ network: 'supported', query: { ...idle, isPending: false, isFetching: true, data } })).toMatchObject({ kind: 'ready', refreshing: true })
  })
  test('old data is kept on screen when a refresh fails, and is marked as possibly out of date', () => {
    const data = overview()
    expect(deriveViewState({ network: 'supported', query: { ...idle, isPending: false, isError: true, data, error: new Error('x') } })).toMatchObject({ kind: 'ready', stale: true, overview: data })
  })
})

describe('partial data', () => {
  test('one failed section is partial, all failed is not, none failed is not', () => {
    expect(isPartial(overview())).toBe(false)
    expect(isPartial(overview({ tokens: fail() }))).toBe(true)
    expect(isPartial(overview({ nativeBalance: fail('provider_timeout', 'rpc'), tokens: fail(), activity: fail() }))).toBe(false)
    expect(failedSections(overview({ tokens: fail(), activity: fail() }))).toEqual(['tokens', 'activity'])
    expect(failedSections(overview({ nativeBalance: ok({ symbol: 'ETH', decimals: 18, raw: '0', formatted: '0' }, 'rpc') }))).toEqual([])
  })
})

describe('appendActivity', () => {
  test('adds older rows, ignores repeats and keeps newest first', () => {
    const a = activity({ id: 'a', hash: 'a', timestamp: '2026-12-16T10:00:00.000Z' })
    const b = activity({ id: 'b', hash: 'b', timestamp: '2026-12-16T09:00:00.000Z' })
    const c = activity({ id: 'c', hash: 'c', timestamp: '2026-12-16T11:00:00.000Z' })
    expect(appendActivity([a], [b, a, c]).map((i) => i.id)).toEqual(['c', 'a', 'b'])
  })
})

describe('routing', () => {
  test('normalizePath drops query, hash and trailing slashes', () => {
    expect(normalizePath('/wallets/')).toBe('/wallets')
    expect(normalizePath('/wallets?x=1#top')).toBe('/wallets')
    expect(normalizePath('')).toBe('/')
    expect(normalizePath('wallets')).toBe('/wallets')
    expect(normalizePath('/')).toBe('/')
  })
  test('every module has a route, and unknown paths have none', () => {
    expect(ROUTES.map((r) => r.path)).toEqual(['/dashboard', '/networks', '/wallets', '/projects', '/alerts', '/discover', '/assistant'])
    expect(matchRoute('/wallets')?.path).toBe('/wallets')
    expect(matchRoute('/wallets/')?.path).toBe('/wallets')
    expect(matchRoute('/dashboard?tab=1')?.path).toBe('/dashboard')
    expect(matchRoute('/nope')).toBeUndefined()
    expect(matchRoute('/wallets/extra')).toBeUndefined()
    expect(matchRoute('/')).toBeUndefined()
  })
})
