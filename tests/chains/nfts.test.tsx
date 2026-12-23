import { describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { createNftService } from '../../server/networks/nfts'
import { createNetworkRuntime, networkEndpoint, parseRead } from '../../server/networks/endpoint'
import { NftsSection } from '../../src/features/network/NativeAccount'
import { I18nProvider } from '../../src/lib/i18n'
import type { NSection, NetworkSectionResponse, NftsPage } from '../../src/shared/networkData'
import { hasNfts, nftSupport } from '../../src/shared/nfts'
import { networkByKey, type NetworkDef } from '../../src/shared/networks'
import { get } from '../fixtures/api'
import { NO_WAIT, fakeFetch, type Route } from '../networks/fakes'

const net = (k: string) => networkByKey(k) as NetworkDef
const TONA = 'UQAmdkI6NheiTIhGZX1c7sLJt9o2dXKxkpCMNsBaprmcIvTy'
const deps = (routes: Route[]) => {
  const f = fakeFetch(routes)
  return { f, deps: { timeoutMs: 2000, fetchImpl: f.fetchImpl, retry: NO_WAIT, paceMs: 0 } }
}
const bodyOf = (b: unknown) => JSON.stringify(b)
const bytes = (v: unknown) => Array.from(Buffer.from(JSON.stringify(v)))
const callResult = (v: unknown) => ({ jsonrpc: '2.0', id: 1, result: { result: bytes(v), logs: [] } })
const callError = { jsonrpc: '2.0', id: 1, result: { error: 'wasm execution failed with error: MethodResolveError(MethodNotFound)', logs: [] } }

// The shapes below are the ones the real services answered on 2026-12-23 (see docs/CHAIN_INTEGRATION_STATUS.md); the values are trimmed.
const tonItem = (hex: string, trust: string, name: string) => ({ address: `0:${hex.repeat(64)}`, index: 4649690628330374100, owner: { address: `0:${'26'.repeat(32)}` }, collection: { address: `0:${'46'.repeat(32)}`, name: 'Plush Pepes' }, verified: true, trust, metadata: { name, image: 'https://nft.example/x.webp', lottie: 'https://nft.example/x.json' } })

describe('[fixture] NFTs on TON, as TonAPI answers', () => {
  test('items keep their address as identity, the source flag as trust, scam-flagged items are left out and counted, no picture is carried', async () => {
    const { f, deps: d } = deps([{ match: (u) => u.hostname === 'tonapi.io', reply: { nft_items: [tonItem('a', 'whitelist', 'Plush Pepe #173'), tonItem('b', 'none', '<b>Odd</b> name'), tonItem('c', 'blacklist', 'Free gift'), tonItem('d', 'graylist', '')] } }])
    const r = await createNftService({ deps: d, ttlMs: 0 }).read(net('ton'), TONA, null)
    expect(r.result.status).toBe('ok')
    if (r.result.status !== 'ok') return
    const p = r.result.data
    expect(p.items.map((i) => [i.name, i.trust])).toEqual([['Plush Pepe #173', 'verified'], [' b Odd /b  name'.replace(/\s+/g, ' ').trim(), 'unverified'], [null, 'unverified']])
    expect(p.hidden).toBe(1)
    expect(p.items[0]?.collectionName).toBe('Plush Pepes')
    expect(p.items[0]?.explorerUrl).toBe(`https://tonviewer.com/${p.items[0]?.id}`)
    expect(p.items[0]?.tokenId).toBe(p.items[0]?.id) // the index of a TON NFT can exceed 2^53, so the address is the identity
    expect(JSON.stringify(p)).not.toContain('nft.example') // no picture or animation link goes to the screen
    expect(p.nextCursor).toBeNull() // fewer than a full page
    expect(f.calls[0]?.url.searchParams.get('limit')).toBe('25')
  })
  test('a full page has a cursor that continues by offset; a bad cursor is refused; a failing source is an error, never an empty list', async () => {
    const full = Array.from({ length: 25 }, (_, i) => tonItem(i.toString(16).padStart(2, '0'), 'whitelist', `N${i}`))
    const { f, deps: d } = deps([{ match: () => true, reply: { nft_items: full } }])
    const svc = createNftService({ deps: d, ttlMs: 0 })
    const first = await svc.read(net('ton'), TONA, null)
    const next = first.result.status === 'ok' ? first.result.data.nextCursor : null
    expect(next).toBeTruthy()
    await svc.read(net('ton'), TONA, next)
    expect(f.calls[1]?.url.searchParams.get('offset')).toBe('25')
    const bad = await svc.read(net('ton'), TONA, Buffer.from('{"offset":-1}').toString('base64url'))
    expect(bad.result).toEqual({ status: 'error', error: { code: 'invalid_parameter' } })
    const down = await createNftService({ deps: deps([{ match: () => true, reply: {}, status: 503 }]).deps, ttlMs: 0 }).read(net('ton'), TONA, null)
    expect(down.result.status).toBe('error')
  })
})

describe('[fixture] NFTs on NEAR, as the collection contracts answer', () => {
  const token = (id: string, title: string | null) => ({ token_id: id, owner_id: 'near', metadata: { title, media: 'data:image/jpeg;base64,AAAA', reference: null }, approved_account_ids: {} })
  const routes = (): Route[] => [
    { match: (u) => u.hostname === 'api.fastnear.com', reply: { account_id: 'near', tokens: [{ contract_id: 'cutepenguinclub.tenk.near' }, { contract_id: 'comic.paras.near' }, { contract_id: 'near_starter_fmfw.near' }, { contract_id: 'Bad Contract' }, { contract_id: 'empty.near' }, { contract_id: 'later.near' }] } },
    { match: (_u, b) => bodyOf(b).includes('comic.paras.near'), reply: callError },
    { match: (_u, b) => bodyOf(b).includes('nft_supply_for_owner') && bodyOf(b).includes('empty.near'), reply: callResult('0') },
    { match: (_u, b) => bodyOf(b).includes('nft_supply_for_owner') && bodyOf(b).includes('near_starter_fmfw.near'), reply: callResult('16') },
    { match: (_u, b) => bodyOf(b).includes('nft_supply_for_owner'), reply: callResult('3') },
    { match: (_u, b) => bodyOf(b).includes('nft_metadata') && bodyOf(b).includes('near_starter'), reply: callResult({ name: 'Starter', symbol: 'ST' }) },
    { match: (_u, b) => bodyOf(b).includes('nft_metadata'), reply: callResult({ name: 'Cute Penguin Club', symbol: 'cpc' }) },
    { match: (_u, b) => bodyOf(b).includes('nft_tokens_for_owner'), reply: callResult([token('2039', '2039'), token('1070', null), token('77/3', 'Odd id')]) },
  ]
  test('each collection says how many tokens the account holds now and lists the first few; an unreadable contract is reported as unreadable', async () => {
    const { deps: d } = deps(routes())
    const svc = createNftService({ deps: d, ttlMs: 0 })
    const r = await svc.read(net('near'), 'near', null)
    expect(r.result.status).toBe('ok')
    if (r.result.status !== 'ok') return
    const p = r.result.data
    expect(p.collections?.map((c) => [c.id, c.count, c.shown, c.readable])).toEqual([
      ['cutepenguinclub.tenk.near', 3, 3, true],
      ['comic.paras.near', null, 0, false],
      ['near_starter_fmfw.near', 16, 3, true],
      ['empty.near', 0, 0, true],
    ])
    expect(p.items[0]).toMatchObject({ id: 'cutepenguinclub.tenk.near#2039', collectionName: 'Cute Penguin Club', tokenId: '2039', trust: 'unknown' })
    expect(p.items[1]?.name).toBe('#1070') // a token without a title is named by its id, nothing is invented
    expect(p.items[2]?.explorerUrl).toBe('https://nearblocks.io/nft-token/cutepenguinclub.tenk.near/77%2F3')
    expect(JSON.stringify(p)).not.toContain('base64') // media is never carried
    expect(p.nextCursor).toBeTruthy() // a 5th contract is left, "Bad Contract" was not a valid account and was dropped
    const more = await svc.read(net('near'), 'near', p.nextCursor)
    expect(more.result.status === 'ok' ? more.result.data.collections?.map((c) => c.id) : null).toEqual(['later.near'])
  })
  test('a value that is not a NEAR account never reaches a URL, and a failing index is an error, not an empty list', async () => {
    const { f, deps: d } = deps([{ match: () => true, reply: {} }])
    const r = await createNftService({ deps: d, ttlMs: 0 }).read(net('near'), '../x', null)
    expect(r.result).toEqual({ status: 'error', error: { code: 'invalid_address' } })
    expect(f.calls.length).toBe(0)
    const down = await createNftService({ deps: deps([{ match: () => true, reply: {}, status: 503 }]).deps, ttlMs: 0 }).read(net('near'), 'near', null)
    expect(down.result.status).toBe('error')
  })
})

describe('NFT support is stated per network, and the endpoint takes only what an NFT read needs', () => {
  test('only the networks with a verified source offer NFTs; the others say so', async () => {
    expect(['ton', 'near'].every((k) => hasNfts(net(k)))).toBe(true)
    expect(['ethereum', 'solana', 'sui', 'cardano', 'tron', 'arbitrum', 'arc-testnet'].some((k) => hasNfts(net(k)))).toBe(false)
    expect(nftSupport(net('solana')).state).toBe('unavailable')
    const r = await createNftService({ deps: deps([{ match: () => true, reply: {} }]).deps }).read(net('solana'), 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ', null)
    expect(r.result.status).toBe('unsupported')
  })
  test('the nfts section validates the address by the network family and refuses anything else', async () => {
    const stub = { read: (n: NetworkDef, address: string, cursor: string | null) => Promise.resolve({ network: { key: n.key, scope: n.scope }, address, section: 'nfts' as const, generatedAt: 'x', result: { status: 'ok' as const, data: { items: [], nextCursor: cursor, coverage: '' } } }) }
    const runtime = createNetworkRuntime({}, undefined, undefined, undefined, undefined, stub)
    const handler = networkEndpoint(() => runtime)
    const ok = await get(handler, { network: 'ton', address: TONA, section: 'nfts' })
    expect(ok.status).toBe(200)
    expect((await get(handler, { network: 'ton', address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', section: 'nfts' })).status).toBe(400)
    expect((await get(handler, { network: 'ton', address: TONA, section: 'nfts', cursor: 'a b;evil' })).status).toBe(400)
    expect((await get(handler, { network: 'ton', address: TONA, section: 'nfts', ids: 'x' })).status).toBe(400)
    expect((await get(handler, { network: 'nowhere', address: TONA, section: 'nfts' })).status).toBe(400)
    // The generic reader still does not serve NFTs by itself.
    expect(() => parseRead({ network: 'ton', address: TONA, section: 'nfts' })).toThrow()
  })
})

function renderWith(node: ReactNode, n: NetworkDef, address: string, pages: Array<NSection<unknown>>) {
  const client = new QueryClient()
  const data: NetworkSectionResponse<unknown>[] = pages.map((result) => ({ network: { key: n.key, scope: n.scope, family: n.family }, address, section: 'nfts', generatedAt: '2026-12-23T00:00:00Z', result }))
  client.setQueryData(['native', n.scope, address, 'nfts'], { pages: data, pageParams: data.map(() => null) })
  return renderToString(<QueryClientProvider client={client}><I18nProvider>{node}</I18nProvider></QueryClientProvider>)
}
const textOf = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

describe('[fixture] the NFTs section tells the truth about what it read', () => {
  const page: NftsPage = {
    items: [{ id: 'a#1', collectionId: 'a.near', collectionName: 'Cute Penguin Club', tokenId: '1', name: 'Penguin 1', trust: 'unknown', explorerUrl: 'https://nearblocks.io/nft-token/a.near/1' }],
    collections: [{ id: 'a.near', name: 'Cute Penguin Club', count: 3, shown: 1, readable: true }, { id: 'comic.paras.near', name: null, count: null, shown: 0, readable: false }],
    hidden: 2,
    nextCursor: null,
    coverage: '',
  }
  test('counts, unreadable collections and left-out scam items are said in words; there is no price and no picture', () => {
    const t = textOf(renderWith(<NftsSection net={net('near')} address="near" />, net('near'), 'near', [{ status: 'ok', data: page }]))
    expect(t).toContain('NFTs')
    expect(t).toContain('They have no price here and are not in the total')
    expect(t).toContain('Cute Penguin Club: holds 3, 1 listed')
    expect(t).toContain('Penguin 1')
    expect(t).toContain('comic.paras.near')
    expect(t).toContain('unknown, not zero')
    expect(t).toContain('Items the source flags as scam and leaves out: 2')
    expect(renderWith(<NftsSection net={net('near')} address="near" />, net('near'), 'near', [{ status: 'ok', data: page }])).not.toContain('<img')
  })
  test('a failed read is a failure with a retry, not "no NFTs"; an empty answer is stated as the source\'s own', () => {
    const failed = textOf(renderWith(<NftsSection net={net('ton')} address={TONA} />, net('ton'), TONA, [{ status: 'error', error: { code: 'provider_rate_limited' } }]))
    expect(failed).toContain('Could not read the NFTs')
    expect(failed).toContain('This is not an empty result')
    expect(failed).not.toContain('lists no NFTs')
    const none = textOf(renderWith(<NftsSection net={net('ton')} address={TONA} />, net('ton'), TONA, [{ status: 'ok', data: { items: [], nextCursor: null, coverage: '' } }]))
    expect(none).toContain('The source lists no NFTs for this address')
  })
  test('a network without a source shows no NFT card at all', () => {
    const h = renderWith(<NftsSection net={net('solana')} address="GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ" />, net('solana'), 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ', [])
    expect(textOf(h)).not.toContain('NFTs')
  })
})
