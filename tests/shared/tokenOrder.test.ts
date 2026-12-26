import { describe, expect, it } from 'bun:test'
import { orderTokens } from '../../src/shared/tokenOrder.js'

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const token = (id: string, symbol: string, raw: string) => ({ id, symbol, name: null, raw, decimals: 0 })
const quote = (usd: number) => ({ usd, symbol: null, confidence: 0.99, at: null })
const none = () => false

describe('orderTokens', () => {
  it('puts known first and orders the rest by value, not by quantity', () => {
    const list = [token('a', 'CHEAP', '1000'), token('b', 'DEAR', '1'), token(USDC, 'USDC', '1'), token('c', 'NOPRICE', '9999')]
    const result = orderTokens('base', list, { a: quote(0.001), b: quote(500), [USDC]: quote(1) }, none)

    expect(result.main.map((item) => item.symbol).join()).toBe('USDC,DEAR,CHEAP')
    expect(result.unverified.map((item) => item.symbol).join()).toBe('NOPRICE')
  })

  it('keeps a suspect apart even with a price, and hides nothing without prices', () => {
    const scam = token('d', 'claim.example.com', '1')
    const plain = token('e', 'PLAIN', '1')

    expect(orderTokens('base', [scam], { d: quote(1000) }, none).suspects).toHaveLength(1)
    expect(orderTokens('base', [plain], null, none).main).toHaveLength(1)
    expect(orderTokens('cardano', [plain], {}, none).main).toHaveLength(1)
  })
})
