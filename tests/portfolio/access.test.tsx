import { describe, expect, test } from 'bun:test'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { checkLookup } from '../../src/features/portfolio/lookup'
import { answerFor, assetIn, detectIntent, networkIn, type Scope } from '../../src/features/portfolio/ask'
import { consolidate, exposureOf, forWallet } from '../../src/features/portfolio/engine'
import type { PriceBook, SavedWallet, WalletNetworkInput } from '../../src/features/portfolio/model'
import { WalletPage } from '../../src/features/portfolio/WalletPage'
import { NetworkWalletsList } from '../../src/features/portfolio/NetworkWallets'
import { diffSnapshots } from '../../src/features/portfolio/snapshots'
import { addWallet, addressProblem, getWallets, includedOf, resetWallets, setIncluded, walletsKey } from '../../src/features/portfolio/store'
import { I18nProvider } from '../../src/lib/i18n'

const EVM = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
const SOL = 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ'
const SUI = `0x${'b5'.repeat(32)}`
const STAKE = 'stake1u8mt5gqclkq0swmvzx9lvq4jgwsnx9yh030yrxwqwllu0mq2m0l4n'
const ADDR = 'addr1qxl05r7h59tcxqdlrtr0ej8drp0pq4xfa0z53px0pkhs0y8khgsp3lvqlqakcyvt7cptysapxv2fwlz7gxvuqallclkqa6mnxy'

describe('an address is checked by the rules of the network chosen, and nothing else', () => {
  test('each family accepts only its own format; a well-formed address of another family is a wrong network, not a typo', () => {
    expect(addressProblem('ethereum', EVM)).toBeNull()
    expect(addressProblem('base', EVM)).toBeNull() // the same EVM address is valid on every EVM network
    expect(addressProblem('solana', SOL)).toBeNull()
    expect(addressProblem('sui', SUI)).toBeNull()
    expect(addressProblem('cardano', ADDR)).toBeNull()
    expect(addressProblem('cardano', STAKE)).toBeNull()
    expect(addressProblem('solana', EVM)).toBe('wrong-network')
    expect(addressProblem('ethereum', SOL)).toBe('wrong-network')
    expect(addressProblem('ethereum', SUI)).toBe('wrong-network') // 0x + 64 hex is a Sui address, not an EVM one
    expect(addressProblem('sui', EVM)).toBe('wrong-network')
    expect(addressProblem('cardano', EVM)).toBe('wrong-network')
    expect(addressProblem('solana', ADDR)).toBe('wrong-network')
    expect(addressProblem('ethereum', 'hello')).toBe('invalid-address')
    expect(addressProblem('ethereum', '0x123')).toBe('invalid-address')
    expect(addressProblem('ethereum', EVM.slice(0, -1) + '0'.replace('0', 'z'))).toBe('invalid-address')
    expect(addressProblem('cardano', STAKE.slice(0, -1) + 'q')).toBe('invalid-address') // checksum
    expect(addressProblem('nowhere', EVM)).toBe('invalid-address')
  })
  test('a mixed-case EVM address with a wrong checksum is refused', () => {
    expect(addressProblem('ethereum', '0xd8DA6BF26964aF9D7eEd9e03E53415D37aA96045')).toBe('invalid-address')
  })
  test('the look-up needs a network, and every network chosen must fit the address', () => {
    expect(checkLookup(EVM, [])).toBe('no-network')
    expect(checkLookup('', ['ethereum'])).toBe('invalid-address')
    expect(checkLookup(EVM, ['ethereum', 'base', 'hyperevm'])).toBeNull()
    expect(checkLookup(EVM, ['ethereum', 'solana'])).toBe('wrong-network')
    expect(checkLookup(SOL, ['solana'])).toBeNull()
    expect(checkLookup(STAKE, ['cardano'])).toBeNull()
  })
  test('only networks whose reading is really implemented are offered', () => {
    const src = readFileSync('src/features/portfolio/store.ts', 'utf8')
    expect(src).toContain("n.state === 'active' || n.state === 'limited'")
  })
})

describe('following: one entry per address, however it came in', () => {
  test('the same address typed and then connected is one entry, keeps its name, and becomes a connected one', () => {
    resetWallets()
    expect(addWallet({ label: 'Savings', address: EVM, networks: ['ethereum'], origin: 'manual' })).toMatchObject({ ok: true, merged: [] })
    const again = addWallet({ address: EVM.toLowerCase(), networks: ['ethereum', 'base'], origin: 'connected' })
    expect(again).toMatchObject({ ok: true, merged: ['base'] })
    expect(getWallets()).toHaveLength(1)
    expect(getWallets()[0]).toMatchObject({ label: 'Savings', origin: 'connected', networks: ['ethereum', 'base'] })
    expect(addWallet({ address: EVM, networks: ['base'] })).toEqual({ ok: false, reason: 'already-followed' })
    resetWallets()
  })
  test('the same EVM address on other networks is the same entry with more networks; different addresses are different entries, also on one network', () => {
    resetWallets()
    addWallet({ address: EVM, networks: ['ethereum'] })
    addWallet({ address: `0x${'1'.repeat(40)}`, networks: ['ethereum'] })
    addWallet({ address: `0x${'2'.repeat(40)}`, networks: ['ethereum'] })
    addWallet({ address: EVM, networks: ['hyperevm'] })
    expect(getWallets()).toHaveLength(3)
    expect(getWallets()[0]?.networks).toEqual(['ethereum', 'hyperevm'])
    resetWallets()
  })
  test('an address left out stays in the list but not in the portfolio, its history key or the answers; adding it again brings it back', () => {
    resetWallets()
    addWallet({ address: EVM, networks: ['ethereum'] })
    addWallet({ address: SOL })
    const [a, b] = getWallets()
    const both = walletsKey(getWallets())
    setIncluded(b?.id ?? '', false)
    expect(getWallets()).toHaveLength(2)
    expect(includedOf(getWallets()).map((w) => w.id)).toEqual([a?.id])
    expect(walletsKey(getWallets())).not.toBe(both)
    expect(addWallet({ address: SOL })).toMatchObject({ ok: true })
    expect(includedOf(getWallets())).toHaveLength(2)
    resetWallets()
  })
  test('Solana, Sui and Cardano addresses keep their own network; a stake address is Cardano', () => {
    resetWallets()
    expect(addWallet({ address: SOL })).toMatchObject({ ok: true, wallet: { family: 'solana', networks: ['solana'] } })
    expect(addWallet({ address: SUI })).toMatchObject({ ok: true, wallet: { family: 'sui', networks: ['sui'] } })
    expect(addWallet({ address: STAKE })).toMatchObject({ ok: true, wallet: { family: 'cardano', networks: ['cardano'] } })
    expect(addWallet({ address: ADDR })).toMatchObject({ ok: true, wallet: { family: 'cardano' } })
    resetWallets()
  })
})

// FIXTURES for the consolidation across addresses and the questions about them.
const W = (id: string, label: string): SavedWallet => ({ id, label, origin: 'manual', included: true, family: 'evm', address: `0x${id.padEnd(40, '0')}`, networks: ['ethereum', 'base'], addedAt: '2026-12-20T00:00:00Z' })
const wa = W('a1', 'Main')
const wb = W('b2', 'Savings')
const ok = <T,>(data: T) => ({ status: 'ok' as const, data })
const eth = (raw: string) => ok({ raw, decimals: 18, symbol: 'ETH' })
const inp = (walletId: string, networkKey: string, raw: string): WalletNetworkInput => ({ walletId, networkKey, balance: eth(raw), tokens: ok({ items: [], more: false }), positions: { status: 'unsupported', reason: 'x' } })
const prices: PriceBook = { ethereum: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null } } }, base: { status: 'ok', quotes: { native: { usd: 2000, symbol: 'ETH', confidence: 0.99, at: null } } } }
const p = consolidate([wa, wb], [inp('a1', 'ethereum', '1000000000000000000'), inp('a1', 'base', '500000000000000000'), inp('b2', 'ethereum', '2000000000000000000')], prices, new Date('2026-12-20T12:00:00Z'))
const none = diffSnapshots(null, { at: p.generatedAt, walletsKey: 'x', totalUsd: 0, complete: true, byNetwork: {}, holdings: {}, reads: {} })
const tr = (s: string, v: Record<string, string | number> = {}) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(v[k] ?? ''))
const scopeAll = (question: string): Scope => ({ names: ['Main', 'Savings'], left: [], parts: [{ label: 'Main', view: forWallet(p, 'a1') }, { label: 'Savings', view: forWallet(p, 'b2') }], question })

describe('[fixture] several addresses together, and questions about them', () => {
  test('the portfolio adds the addresses, keeps each one\'s part, and shares add up to the whole', () => {
    expect(p.totalUsd).toBeCloseTo(7000, 6)
    expect(forWallet(p, 'a1').totalUsd).toBeCloseTo(3000, 6)
    expect(forWallet(p, 'b2').totalUsd).toBeCloseTo(4000, 6)
    expect(p.holdings.find((h) => h.networkKey === 'ethereum')?.wallets.map((w) => w.walletId)).toEqual(['a1', 'b2'])
  })
  test('the new questions are understood in three languages', () => {
    expect(detectIntent('Qual é a distribuição do meu patrimônio entre minhas carteiras?')).toBe('distribution')
    expect(detectIntent('¿Cómo se reparte mi patrimonio entre mis carteras?')).toBe('distribution')
    expect(detectIntent('Which assets appear on more than one network?')).toBe('multinetwork')
    expect(detectIntent('Quais ativos aparecem em mais de uma rede?')).toBe('multinetwork')
    expect(detectIntent('Qual carteira possui a maior exposição a ETH?')).toBe('exposure')
    expect(detectIntent('Quanto tenho nesta carteira?')).toBe('wallet')
    expect(detectIntent('Quanto tenho em staking nesta rede?')).toBe('staking')
    expect(networkIn('Quanto tenho em staking na Cardano?')).toBe('cardano')
    expect(networkIn('staking on this network')).toBeNull() // no network is guessed
    expect(assetIn('maior exposição a ETH')).toBe('ETH')
    expect(assetIn('exposure to stablecoins')).toBe('USD stablecoins')
    expect(assetIn('exposure to something')).toBeNull()
  })
  test('distribution between the addresses: each one\'s value and share', () => {
    const a = answerFor('distribution', p, exposureOf(p), none, tr, 'en', scopeAll('distribution'))
    expect(a.lines).toEqual(['Savings: $4,000.00 (57%).'.replace('$4,000.00', '$4,000'), 'Main: $3,000 (43%).'].map((x) => x))
  })
  test('which wallet has the most exposure to an asset: the right one, in order, and a clear request when no asset is named', () => {
    const a = answerFor('exposure', p, exposureOf(p), none, tr, 'en', scopeAll('Which wallet has the most exposure to ETH?'))
    expect(a.lines[0]).toBe('Savings has the most exposure to ETH: $4,000.')
    expect(a.lines[1]).toBe('Main: $3,000.')
    expect(answerFor('exposure', p, exposureOf(p), none, tr, 'en', scopeAll('which wallet has the most exposure?')).lines[0]).toContain('Say which asset')
    expect(answerFor('exposure', p, exposureOf(p), none, tr, 'en', scopeAll('exposure to HYPE')).lines[0]).toContain('None of the addresses in this answer holds HYPE')
  })
  test('the same asset on more than one network is found by family, never by name alone', () => {
    const a = answerFor('multinetwork', p, exposureOf(p), none, tr, 'en', scopeAll('multi'))
    expect(a.lines[0]).toContain('ETH: Ethereum $6,000')
    expect(a.lines[0]).toContain('Base $1,000')
    expect(a.limits.join(' ')).toContain('the same name can be a different token')
  })
  test('one address: only its data, and the answer names who it is about and who was left out', () => {
    const one = forWallet(p, 'a1')
    const scope: Scope = { names: ['Main'], left: ['Savings'], parts: [{ label: 'Main', view: one }], question: 'how much in this wallet' }
    const a = answerFor('wallet', one, exposureOf(one), none, tr, 'en', scope)
    expect(a.lines[0]).toBe('Estimated value in Main: $3,000.')
    expect(a.basis.join(' ')).toContain('Addresses in this answer: Main.')
    expect(a.basis.join(' ')).toContain('Left out of this answer: Savings.')
    expect(a.lines.join(' ')).not.toContain('4,000')
  })
  test('distribution with one address says there is nothing to spread', () => {
    const one = forWallet(p, 'a1')
    expect(answerFor('distribution', one, exposureOf(one), none, tr, 'en', { names: ['Main'], left: [], parts: [{ label: 'Main', view: one }], question: '' }).lines[0]).toContain('nothing to spread')
  })
})

describe('[fixture] the pages', () => {
  const html = (node: React.ReactNode) => renderToString(<QueryClientProvider client={new QueryClient()}><I18nProvider>{node}</I18nProvider></QueryClientProvider>)
  const text = (h: string) => h.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')
  test('the page of an address says what it is, where it comes from, how old it is, and keeps the network chosen', () => {
    const h = html(<WalletPage wallet={wa} portfolio={p} networkKey="base" busy={[]} onRefresh={() => undefined} connected={[]} />)
    const t = text(h)
    expect(t).toContain('Main')
    expect(t).toContain('Public address · Base')
    expect(t).toContain(wa.address)
    expect(t).toContain('This is only this address. It is not what the network as a whole is doing')
    expect(t).toContain('Open the page of Base')
    expect(t).toContain('$1,000') // Base only: 0.5 ETH
    expect(t).not.toContain('$3,000') // not the other network's value
    expect(t).toContain('Transactions on Base')
    expect(h).toContain('href="/networks/base"')
    expect(h).toContain('aria-pressed="true"')
  })
  test('connected, was connected and left-out addresses are told apart', () => {
    const connected = html(<WalletPage wallet={wa} portfolio={p} networkKey={null} busy={[]} onRefresh={() => undefined} connected={[wa.address]} />)
    expect(text(connected)).toContain('Connected now')
    const gone = html(<WalletPage wallet={{ ...wa, origin: 'connected' }} portfolio={p} networkKey={null} busy={[]} onRefresh={() => undefined} connected={[]} />)
    expect(text(gone)).toContain('Was connected')
    const paused = html(<WalletPage wallet={{ ...wa, included: false }} portfolio={p} networkKey={null} busy={[]} onRefresh={() => undefined} connected={[]} />)
    expect(text(paused)).toContain('Not in the total')
    expect(text(paused)).toContain('is left out of the portfolio')
  })
  test('with nothing read, the page says so and does not say zero', () => {
    const t = text(html(<WalletPage wallet={wa} portfolio={null} networkKey={null} busy={[]} onRefresh={() => undefined} connected={[]} />))
    expect(t).toContain('Nothing has been read for this address. That says nothing about it being empty.')
    expect(t).not.toContain('$0')
  })
  test('the network page lists followed addresses by name only; with none on that network it renders nothing', () => {
    expect(html(<NetworkWalletsList wallets={[wa]} networkKey="solana" reads={{}} />)).not.toContain('Addresses you follow on this network')
    const h = html(<NetworkWalletsList wallets={[wa, wb]} networkKey="base" reads={{}} />)
    expect(h).toContain('Addresses you follow on this network')
    expect(h).toContain('/wallets?wallet=a1&amp;network=base')
    expect(text(h)).toContain('not read yet')
    expect(text(h)).not.toMatch(/\$\d/) // names and times only: no value of theirs on a network page
  })
  test('both ways in carry the same weight: two cards, neither marked optional-only, the lookup first on a narrow screen, no secret asked', () => {
    const src = readFileSync('src/features/portfolio/AccessModes.tsx', 'utf8')
    expect(src).toContain("t('Connect a wallet')")
    expect(src).toContain("t('Look up a public address')")
    expect(src).toContain('order-1 min-w-0 lg:order-2')
    expect(src).not.toMatch(/seed|mnemonic|private key|password/i)
    expect(src).not.toMatch(/useWriteContract|useSendTransaction|signMessage|signTypedData/)
    const home = readFileSync('src/features/portfolio/index.tsx', 'utf8')
    expect(home).toContain('<AccessModes />') // the first screen, with no address followed
    expect(home).toContain('<AccessModes compact />') // and always reachable afterwards
  })
})

describe('privacy: nothing about an address goes to a log, and nothing is stored on a server', () => {
  test('no log line in the server or the API carries an address, a key or the question', () => {
    const files = ['server/engine/handler.ts', 'server/intelligence/runtime.ts', 'server/intelligence-api/handler.ts', 'server/networks/endpoint.ts', 'server/portfolio/positions.ts', 'server/portfolio/prices.ts']
    for (const f of files) for (const line of readFileSync(f, 'utf8').split('\n').filter((l) => /console\./.test(l))) expect(line).not.toMatch(/address|\breq\b|query|body|0x|apikey|secret/i)
  })
  test('the followed addresses, the readings and the history are written to the browser only', () => {
    for (const f of ['store.ts', 'reads.ts', 'snapshots.ts']) {
      const src = readFileSync(`src/features/portfolio/${f}`, 'utf8')
      expect(src).toContain('localStorage')
      expect(src).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|navigator\.send/)
    }
  })
})
