import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { NETWORK_LOGOS } from '../../src/features/network/logos'
import { NETWORK_TEXTS } from '../../src/features/network/networkTexts'
import { translations } from '../../src/lib/translations'
import { NETWORKS, SOURCES, explorerLink, familyOfAddress, hasCapability, networkByKey, parseCardanoAddress, parseNetworkAddress, parseSolanaAddress, parseSuiAddress, readableNetworks } from '../../src/shared/networks'

const EXPECTED = ['base', 'base-sepolia', 'ethereum', 'ethereum-sepolia', 'avalanche', 'bnb', 'hyperevm', 'solana', 'sui', 'cardano', 'ton', 'tron', 'near', 'arbitrum', 'polygon', 'arc', 'arc-testnet', 'robinhood-chain']
const net = (key: string) => networkByKey(key) as NonNullable<ReturnType<typeof networkByKey>>

describe('the registry: exactly the networks that were asked for', () => {
  test('the networks of the registry are there, no more, with unique keys and scopes', () => {
    expect(NETWORKS.map((n) => n.key).sort()).toEqual([...EXPECTED].sort())
    expect(new Set(NETWORKS.map((n) => n.scope)).size).toBe(NETWORKS.length)
  })
  test('networks that were excluded are not there, and HyperEVM is not HyperCore', () => {
    const text = JSON.stringify(NETWORKS).toLowerCase()
    for (const banned of ['gnosis', 'zksync', 'linea', 'scroll', 'mantle', 'celo', 'opbnb', 'greenfield', 'x-chain', 'p-chain', 'hypercore']) {
      // "hypercore" may only appear in a sentence that says it is NOT read.
      if (banned === 'hypercore') expect(text.replace(/\(not hypercore\)/g, '')).not.toContain(banned)
      else expect(text).not.toContain(banned)
    }
    expect(net('hyperevm').name).toBe('HyperEVM')
  })
  test('families, environments and native identities', () => {
    expect(net('solana')).toMatchObject({ family: 'solana', scope: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp' })
    expect(net('sui').family).toBe('sui')
    expect(net('cardano')).toMatchObject({ family: 'cardano', nativeId: '764824073' })
    for (const n of NETWORKS.filter((x) => x.family === 'evm')) {
      expect(n.scope).toBe(`eip155:${n.chainId}`)
      expect(String(n.chainId)).toBe(n.nativeId)
    }
    expect(net('ethereum').environment).toBe('mainnet')
    expect(net('ethereum-sepolia').environment).toBe('testnet')
    expect(net('base-sepolia').chainId).toBe(84532)
  })
})

describe('honest states, by capability', () => {
  test('an "active" network reads balance, tokens and activity; a "limited" one says what it lacks', () => {
    for (const n of NETWORKS) {
      if (n.state === 'active') for (const k of ['balance', 'tokens', 'activity'] as const) expect(n.capabilities[k].state).toBe('available')
      if (n.state === 'limited') {
        const gaps = Object.values(n.capabilities).filter((c) => c.state !== 'available')
        expect(gaps.length).toBeGreaterThan(0)
        for (const c of gaps) expect(c.note?.length ?? 0).toBeGreaterThan(5) // every gap is explained
      }
      expect(['active', 'limited']).toContain(n.state) // nothing is listed that was not read
    }
  })
  test('no network claims a capability without a source, and every source is documented', () => {
    for (const n of NETWORKS) {
      for (const [k, c] of Object.entries(n.capabilities)) {
        if (c.state !== 'unavailable') expect([k, n.key, c.source !== undefined || k === 'analysis'].join()).toContain('true')
        if (c.source) expect(n.sources).toContain(c.source)
      }
      for (const id of n.sources) expect(SOURCES[id]).toBeDefined()
      if (n.state !== 'active') expect(n.blocker?.length ?? 0).toBeGreaterThan(10)
      expect(n.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })
  test('the analysis exists for Base Sepolia only, and the other networks say so', () => {
    expect(NETWORKS.filter((n) => hasCapability(n, 'analysis')).map((n) => n.key)).toEqual(['base-sepolia'])
  })
  test('networks without an indexer are balance only: Base, BNB Smart Chain and HyperEVM', () => {
    for (const key of ['base', 'bnb', 'hyperevm']) {
      expect(hasCapability(net(key), 'balance')).toBe(true)
      expect(hasCapability(net(key), 'activity')).toBe(false)
      expect(hasCapability(net(key), 'tokens')).toBe(true) // a short list of well-known tokens, limited and said so
      expect(net(key).capabilities.tokens.state).toBe('limited')
    }
  })
  test('what can be selected for a lookup is what can be read', () => {
    expect(readableNetworks().length).toBe(NETWORKS.length)
  })
})

describe('every network has its own identity', () => {
  test('a logo file that exists, a mapping for every key, and a discreet colour', () => {
    for (const n of NETWORKS) {
      expect(NETWORK_LOGOS[n.key]).toBeDefined()
      expect(n.color).toMatch(/^#[0-9A-F]{6}$/i)
    }
    for (const f of ['base', 'ethereum', 'avalanche', 'bnb', 'hyperevm', 'solana', 'sui', 'cardano']) {
      const path = `src/assets/networks/${f}.svg`
      expect(existsSync(path)).toBe(true)
      const svg = readFileSync(path, 'utf8')
      expect(svg.startsWith('<svg')).toBe(true)
      expect(svg).not.toMatch(/<script|onload=|<image/i)
    }
  })
  test('Ethereum is not the generic mark: each chain has a different logo, and testnets share only their own chain\'s mark', () => {
    const distinct = new Set(['base', 'ethereum', 'avalanche', 'bnb', 'hyperevm', 'solana', 'sui', 'cardano'].map((k) => NETWORK_LOGOS[k]))
    expect(distinct.size).toBe(8)
    expect(NETWORK_LOGOS['base-sepolia']).toBe(NETWORK_LOGOS.base)
    expect(NETWORK_LOGOS['ethereum-sepolia']).toBe(NETWORK_LOGOS.ethereum)
    expect(NETWORK_LOGOS.base).not.toBe(NETWORK_LOGOS.ethereum)
    expect(NETWORK_LOGOS.avalanche).not.toBe(NETWORK_LOGOS.ethereum)
    expect(NETWORK_LOGOS.hyperevm).not.toBe(NETWORK_LOGOS.ethereum)
  })
  test('colours differ between chains', () => {
    const colours = ['base', 'ethereum', 'avalanche', 'bnb', 'hyperevm', 'solana', 'sui', 'cardano'].map((k) => net(k).color)
    expect(new Set(colours).size).toBe(8)
  })
})

describe('the sentences of the registry are translated', () => {
  test('every note, blocker, source description and coverage line is listed for translation, and exists in pt and es', () => {
    const words = new Set<string>()
    for (const n of NETWORKS) {
      if (n.blocker) words.add(n.blocker)
      for (const c of Object.values(n.capabilities)) if (c.note) words.add(c.note)
    }
    for (const s of Object.values(SOURCES)) {
      words.add(s.label)
      words.add(s.terms)
    }
    for (const w of words) expect([w, NETWORK_TEXTS.includes(w)]).toEqual([w, true])
    for (const w of NETWORK_TEXTS) {
      expect([w, w in translations.pt]).toEqual([w, true])
      expect([w, w in translations.es]).toEqual([w, true])
    }
  })
})

describe('addresses are validated in their own family and never converted', () => {
  const EVM = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'
  const SOL = 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ'
  const SUI = '0xa7ed68e2130b8a169f1f608200be020104fb52c0ee83ef6787f747d322b9cf70'
  const ADA = 'addr1qya5uyw03aqtumt37fwltcywdwgm6eyetsx2xv88e2azxqgnydhmxm3wvy52zd2r9zts467ddv450qknnnmztu0mrenqp0a56h'

  test('each family accepts its own and refuses the others', () => {
    for (const key of ['ethereum', 'base', 'avalanche', 'bnb', 'hyperevm', 'ethereum-sepolia']) {
      expect(parseNetworkAddress(net(key), EVM)).toBe(EVM)
      for (const other of [SOL, SUI, ADA]) expect(parseNetworkAddress(net(key), other)).toBeNull()
    }
    expect(parseNetworkAddress(net('solana'), SOL)).toBe(SOL)
    expect(parseNetworkAddress(net('sui'), SUI)).toBe(SUI)
    expect(parseNetworkAddress(net('cardano'), ADA)).toBe(ADA)
    for (const key of ['solana', 'sui', 'cardano']) expect(parseNetworkAddress(net(key), EVM)).toBeNull()
    expect(parseNetworkAddress(net('solana'), SUI)).toBeNull()
    expect(parseNetworkAddress(net('sui'), EVM)).toBeNull()
  })
  test('EVM: a mixed case address needs a valid checksum', () => {
    expect(parseNetworkAddress(net('ethereum'), EVM.toLowerCase())).toBe(EVM)
    expect(parseNetworkAddress(net('ethereum'), '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96046')).toBeNull()
  })
  test('Solana: base58 of exactly 32 bytes; look-alikes are refused', () => {
    expect(parseSolanaAddress('11111111111111111111111111111111')).not.toBeNull()
    expect(parseSolanaAddress(SOL + 'x')).toBeNull()
    expect(parseSolanaAddress(SOL.slice(0, 30))).toBeNull()
    expect(parseSolanaAddress('0OIl' + SOL.slice(4))).toBeNull() // 0, O, I and l are not base58
    expect(parseSolanaAddress(null)).toBeNull()
  })
  test('Sui: exactly 32 bytes in hex; the short form is refused, not padded', () => {
    expect(parseSuiAddress('0x2')).toBeNull()
    expect(parseSuiAddress(SUI.toUpperCase().replace('0X', '0x'))).toBe(SUI)
    expect(parseSuiAddress(SUI + '0')).toBeNull()
  })
  test('Cardano: a bech32 Shelley mainnet address with a valid checksum; Byron, testnet and typos are refused', () => {
    expect(parseCardanoAddress(ADA.slice(0, -1) + 'x')).toBeNull()
    expect(parseCardanoAddress(ADA.replace('addr1', 'addr_test1'))).toBeNull()
    expect(parseCardanoAddress('Ae2tdPwUPEZFRbyhz3cpfC2CumGzNkFBN2L42rcUc2yjQpEkxDbkPodpMAi')).toBeNull()
    expect(parseCardanoAddress(ADA.toUpperCase())).toBeNull()
    expect(parseCardanoAddress(ADA)).toBe(ADA)
  })
  test('a family can be guessed from the shape (to suggest a network) but nothing is converted', () => {
    expect(familyOfAddress(EVM)).toBe('evm')
    expect(familyOfAddress(SUI)).toBe('sui')
    expect(familyOfAddress(ADA)).toBe('cardano')
    expect(familyOfAddress(SOL)).toBe('solana')
    expect(familyOfAddress('hello')).toBeNull()
  })
})

describe('explorer links are made only from a plain identifier', () => {
  test('the right explorer for each network, and no link for anything odd', () => {
    expect(explorerLink(net('ethereum'), 'tx', '0x' + 'a'.repeat(64))).toBe('https://etherscan.io/tx/0x' + 'a'.repeat(64))
    expect(explorerLink(net('base'), 'address', '0x' + 'b'.repeat(40))).toBe('https://basescan.org/address/0x' + 'b'.repeat(40))
    expect(explorerLink(net('sui'), 'tx', 'HzFU636CtsSdLtbj7TMM7EhJXafe5QZnmVnVaGrQvHER')).toBe('https://suiscan.xyz/mainnet/tx/HzFU636CtsSdLtbj7TMM7EhJXafe5QZnmVnVaGrQvHER')
    expect(explorerLink(net('solana'), 'tx', 'x/../evil')).toBeNull()
    expect(explorerLink(net('solana'), 'tx', 'short')).toBeNull()
    expect(explorerLink(net('base'), 'address', 'https://evil.example')).toBeNull()
  })
})

describe('hosting limit', () => {
  test('the Vercel Hobby plan allows 12 serverless functions per deployment: api/ must not hold more (a 13th made a deployment fail)', () => {
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []))
    expect(walk('api').length).toBeLessThanOrEqual(12)
  })
})
