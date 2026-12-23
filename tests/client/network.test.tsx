import { describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { ActivitySection, BalanceSection, NativeAccount, NoAnalysis, TokensSection } from '../../src/features/network/NativeAccount'
import { NETWORK_LOGOS } from '../../src/features/network/logos'
import { Capabilities, NetworkMark, StateBadge } from '../../src/features/network/ui'
import { I18nProvider } from '../../src/lib/i18n'
import type { NetworkSectionName, NetworkSectionResponse, NSection } from '../../src/shared/networkData'
import { NETWORKS, networkByKey, type NetworkDef } from '../../src/shared/networks'

const net = (key: string) => networkByKey(key) as NetworkDef
const EVM = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

/** Renders with a cache that already holds the pages given (the screens read them like a finished request). */
function renderRaw(node: ReactNode, seed: Array<{ n: NetworkDef; address: string; section: NetworkSectionName; pages: Array<NSection<unknown>> }>) {
  const client = new QueryClient()
  for (const s of seed) {
    const pages: NetworkSectionResponse<unknown>[] = s.pages.map((result) => ({ network: { key: s.n.key, scope: s.n.scope, family: s.n.family }, address: s.address, section: s.section, generatedAt: '2026-12-18T12:00:00.000Z', result }))
    client.setQueryData(['native', s.n.scope, s.n.family === 'evm' ? s.address.toLowerCase() : s.address, s.section], { pages, pageParams: pages.map(() => null) })
  }
  return renderToString(<QueryClientProvider client={client}><I18nProvider>{node}</I18nProvider></QueryClientProvider>)
}
const render = (node: ReactNode, seed: Parameters<typeof renderRaw>[1]) => text(renderRaw(node, seed))
const ok = (data: unknown): NSection<unknown> => ({ status: 'ok', data })
const ERR: NSection<unknown> = { status: 'error', error: { code: 'provider_rate_limited' } }

describe('[fixture] each network shows its own identity', () => {
  test('name, its own logo, testnet label only for testnets, and a state badge in words', () => {
    for (const n of NETWORKS) {
      const html = renderToString(<I18nProvider><NetworkMark net={n} /></I18nProvider>)
      expect(html).toContain(n.name)
      expect(html).toContain(`src="${NETWORK_LOGOS[n.key]}"`)
      expect(html).toContain(n.color) // the accent in the network's own colour
      expect(html.includes('Testnet')).toBe(n.environment === 'testnet')
    }
    expect(text(renderToString(<I18nProvider><StateBadge state="limited" /></I18nProvider>)).trim()).toBe('Limited')
  })
  test('the family is a technical tag, never the identity: no logo is shared across different chains', () => {
    const marks = ['ethereum', 'base', 'avalanche', 'bnb', 'hyperevm', 'solana', 'sui', 'cardano'].map((k) => renderToString(<I18nProvider><NetworkMark net={net(k)} /></I18nProvider>).match(/src="([^"]+)"/)?.[1])
    expect(new Set(marks).size).toBe(8)
  })
  test('capabilities say what is missing and why, per capability', () => {
    const t = text(renderToString(<I18nProvider><Capabilities net={net('base')} /></I18nProvider>)).replace(/ :/g, ':')
    expect(t).toContain('Balance: available')
    expect(t).toContain('Tokens: limited')
    expect(t).toContain('Only a short list of well-known tokens is checked')
    expect(t).toContain('Activity: not available')
    expect(t).toContain('No keyless indexer reachable from a server.')
    expect(t).toContain('Analysis: not available')
  })
})

describe('[fixture] a native account never shows a failure as zero or empty', () => {
  test('the test-network sentence appears only on test networks; a main network says only that no prices are shown', () => {
    const seed = (key: string, symbol: string) => [{ n: net(key), address: EVM, section: 'balance' as const, pages: [ok({ raw: '1000000000000000000', decimals: 18, symbol })] }]
    const main = render(<BalanceSection net={net('ethereum')} address={EVM} />, seed('ethereum', 'ETH'))
    expect(main).toContain('No prices are shown.')
    expect(main).not.toContain('test network')
    const test = render(<BalanceSection net={net('ethereum-sepolia')} address={EVM} />, seed('ethereum-sepolia', 'ETH'))
    expect(test).toContain('A test network has no market value')
  })
  test('balance: exact amount, symbol, and the explorer of THIS network', () => {
    const html = render(<BalanceSection net={net('ethereum')} address={EVM} />, [{ n: net('ethereum'), address: EVM, section: 'balance', pages: [ok({ raw: '5972408052636643746', decimals: 18, symbol: 'ETH' })] }])
    expect(html).toContain('5.972408 ETH')
    expect(html).toContain('Open in Etherscan')
  })
  test('balance that could not be read: says so, names the reason, and shows no amount', () => {
    const html = render(<BalanceSection net={net('ethereum')} address={EVM} />, [{ n: net('ethereum'), address: EVM, section: 'balance', pages: [ERR] }])
    expect(html).toContain('Could not read the balance')
    expect(html).toContain('This is not an empty result')
    expect(html).not.toMatch(/\b0 ETH\b/)
    expect(html).toContain('Try again')
  })
  test('the same address on two networks never shows the other network\'s reading', () => {
    const seed = [
      { n: net('ethereum'), address: EVM, section: 'balance' as const, pages: [ok({ raw: '1000000000000000000', decimals: 18, symbol: 'ETH' })] },
      { n: net('avalanche'), address: EVM, section: 'balance' as const, pages: [ok({ raw: '2000000000000000000', decimals: 18, symbol: 'AVAX' })] },
    ]
    const eth = render(<BalanceSection net={net('ethereum')} address={EVM} />, seed)
    const avax = render(<BalanceSection net={net('avalanche')} address={EVM} />, seed)
    expect(eth).toContain('1 ETH')
    expect(eth).not.toContain('AVAX')
    expect(avax).toContain('2 AVAX')
    expect(avax).toContain('Open in Snowtrace')
  })
  test('tokens: unsupported says why; an empty list is only shown when the source answered', () => {
    const base = render(<TokensSection net={net('base')} address={EVM} />, [{ n: net('base'), address: EVM, section: 'tokens', pages: [{ status: 'unsupported', reason: 'No keyless indexer reachable from a server.' }] }])
    expect(base).toContain('Not available on this network')
    expect(base).toContain('No keyless indexer reachable from a server.')
    expect(base).not.toContain('lists no tokens')
    const empty = render(<TokensSection net={net('ethereum')} address={EVM} />, [{ n: net('ethereum'), address: EVM, section: 'tokens', pages: [ok({ items: [], nextCursor: null })] }])
    expect(empty).toContain('The source lists no tokens for this address')
    const failed = render(<TokensSection net={net('ethereum')} address={EVM} />, [{ n: net('ethereum'), address: EVM, section: 'tokens', pages: [ERR] }])
    expect(failed).toContain('Could not read the tokens')
    expect(failed).not.toContain('lists no tokens')
  })
  test('tokens without decimals are shown as raw units, not guessed', () => {
    const html = render(<TokensSection net={net('solana')} address="GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ" />, [{ n: net('solana'), address: 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ', section: 'tokens', pages: [ok({ items: [{ id: 'So11111111111111111111111111111111111111112', symbol: null, name: null, raw: '123456789', decimals: null, explorerUrl: null }], nextCursor: null })] }])
    expect(html).toContain('123456789')
    expect(html).toContain('raw units')
    expect(html).toContain('Unnamed asset')
  })
  test('activity: native identifiers, status, position and the explorer; a failed later page keeps the earlier ones', () => {
    const item = { family: 'sui', id: 'HzFU636CtsSdLtbj7TMM7EhJXafe5QZnmVnVaGrQvHER', kind: 'transaction', timestamp: '2026-12-18T14:39:24.929Z', status: 'failed', from: null, to: null, value: null, method: null, position: { label: 'checkpoint', value: 347 }, explorerUrl: 'https://suiscan.xyz/mainnet/tx/HzFU636CtsSdLtbj7TMM7EhJXafe5QZnmVnVaGrQvHER' }
    const addr = '0x' + 'a'.repeat(64)
    const html = render(<ActivitySection net={net('sui')} address={addr} />, [{ n: net('sui'), address: addr, section: 'activity', pages: [ok({ items: [item], nextCursor: 'c', coverage: 'Transactions that affect the address, newest first, with time and result. The transactions are not decoded.' }), ERR] }])
    expect(html).toContain('Checkpoint 347')
    expect(html).toContain('Failed')
    expect(renderRaw(<ActivitySection net={net('sui')} address={addr} />, [{ n: net('sui'), address: addr, section: 'activity', pages: [ok({ items: [item], nextCursor: null, coverage: 'x' })] }])).toContain('href="https://suiscan.xyz/mainnet/tx/HzFU636CtsSdLtbj7TMM7EhJXafe5QZnmVnVaGrQvHER"')
    expect(html).toContain('not decoded')
    expect(html).toContain('Could not read more activity')
    expect(html).toContain('HzFU6')
  })
  test('the whole account explains its sources and limits, and shows the attribution Routescan asks for only where it is used', () => {
    const avax = render(<NativeAccount net={net('avalanche')} address={EVM} />, [])
    expect(avax).toContain('Powered by Routescan.io APIs')
    expect(avax).toContain('Routescan API (keyless)')
    expect(avax).toContain('2 requests per second')
    const sep = render(<NativeAccount net={net('ethereum-sepolia')} address={EVM} />, [])
    expect(sep).not.toContain('Powered by Routescan.io APIs')
    expect(sep).toContain('Blockscout public API')
    const eth = render(<NativeAccount net={net('ethereum')} address={EVM} />, [])
    expect(eth).toContain('Powered by Routescan.io APIs')
    expect(sep).toContain('never shown as zero or as empty')
  })
})

describe('the analysis does not pretend for other networks', () => {
  test('modules say the analysis is for Base Sepolia only and point to where the data still is', () => {
    const t = render(<NoAnalysis net={net('solana')} module="Alerts" />, [])
    expect(t).toContain('Alerts is not available for Solana yet')
    expect(t).toContain('Base Sepolia only')
    expect(t).toContain('can still be read in Wallets')
  })
})
