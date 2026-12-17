import { describe, expect, test } from 'bun:test'
import { CHAINS } from '../../src/chains/registry'
import { activeChainCatalog, chainCatalog, lookupActiveChain } from '../../src/shared/intelligence/chain'
import { entityId, networkOf, parseEntityId } from '../../src/shared/intelligence/ids'
import { SUPPORTED_CHAIN } from '../../src/shared/wallet'

const BASE = 'eip155:84532'
const ADDR = '0xfaec9cdc3ef75713b48f46057b98ba04885e3391'
const HASH = `0x${'ab'.repeat(32)}`

describe('entity ids', () => {
  test('are explicit, lower case and carry the network', () => {
    expect(entityId.chain(BASE)).toBe('chain:eip155:84532')
    expect(entityId.address(BASE, '0xFaEc9cDC3Ef75713b48f46057B98BA04885e3391')).toBe(`address:${BASE}:${ADDR}`)
    expect(entityId.tx(BASE, HASH.toUpperCase().replace('0X', '0x'))).toBe(`tx:${BASE}:${HASH}`)
    expect(entityId.event(BASE, HASH, 7)).toBe(`event:${BASE}:${HASH}:7`)
    expect(entityId.token(BASE, ADDR)).toBe(`token:${BASE}:${ADDR}`)
    expect(entityId.native(BASE)).toBe('native:eip155:84532')
    expect(entityId.block(BASE, 72526630)).toBe('block:eip155:84532:72526630')
  })
  test('read back into their parts', () => {
    expect(parseEntityId(entityId.event(BASE, HASH, 3))).toEqual({ type: 'event', caip2: BASE, hash: HASH, logIndex: 3 })
    expect(parseEntityId(entityId.address(BASE, ADDR))).toEqual({ type: 'address', caip2: BASE, address: ADDR })
    expect(networkOf(entityId.tx(BASE, HASH))).toBe(BASE)
  })
  test('the same address on two networks is two different entities', () => {
    expect(entityId.address('eip155:84532', ADDR)).not.toBe(entityId.address('eip155:11155111', ADDR))
    expect(entityId.tx('eip155:84532', HASH)).not.toBe(entityId.tx('eip155:11155111', HASH))
  })
  test.each([
    '',
    'tx:eip155:84532:0x12',
    `tx:eip155:84532:${HASH}:1`,
    `event:eip155:84532:${HASH}`,
    `event:eip155:84532:${HASH}:-1`,
    `address:eip155:84532:${ADDR.slice(0, 20)}`,
    `address:84532:${ADDR}`,
    `foo:eip155:84532:${ADDR}`,
    `address:eip155:84532:${ADDR.toUpperCase().replace('0X', '0x')}`,
    'chain:eip155:84532:extra',
  ])('refuses %p', (id) => {
    expect(parseEntityId(id)).toBeNull()
  })
  test('refuses anything that is not a string', () => {
    for (const v of [null, undefined, 5, {}, []]) expect(parseEntityId(v)).toBeNull()
  })
})

describe('chain catalog (one list of networks, the registry)', () => {
  test('is derived from the registry: only Base Sepolia is active', () => {
    expect(activeChainCatalog().map((c) => c.key)).toEqual(['base-sepolia'])
    expect(chainCatalog().map((c) => c.key)).toEqual(['base-sepolia', 'ethereum-sepolia'])
    expect(CHAINS.filter((c) => c.status === 'active').map((c) => c.key)).toEqual(['base-sepolia'])
  })
  test('agrees with the constants the screens and the engine use', () => {
    const base = activeChainCatalog()[0]
    expect(base).toMatchObject({ chainId: SUPPORTED_CHAIN.id, caip2: 'eip155:84532', name: SUPPORTED_CHAIN.name, key: SUPPORTED_CHAIN.key, explorerUrl: SUPPORTED_CHAIN.explorerUrl, nativeSymbol: 'ETH', isTestnet: true })
  })
  test('finds an active chain by key, CAIP-2 or id, in any case', () => {
    for (const input of ['base-sepolia', 'Base-Sepolia', 'eip155:84532', '84532', 84532, ' base-sepolia ']) expect(lookupActiveChain(input)).toMatchObject({ ok: true })
  })
  test('refuses planned, unknown and mainnet chains: nothing is enabled by asking', () => {
    expect(lookupActiveChain('ethereum-sepolia')).toEqual({ ok: false, reason: 'not-enabled' })
    expect(lookupActiveChain(11155111)).toEqual({ ok: false, reason: 'not-enabled' })
    expect(lookupActiveChain('base')).toEqual({ ok: false, reason: 'unknown' })
    expect(lookupActiveChain(8453)).toEqual({ ok: false, reason: 'unknown' })
    expect(lookupActiveChain('')).toEqual({ ok: false, reason: 'unknown' })
  })
})
