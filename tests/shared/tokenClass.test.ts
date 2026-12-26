import { describe, expect, it } from 'bun:test'
import { classifyToken } from '../../src/shared/tokenRisk.js'

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const OTHER = '0x1234567890abcdef1234567890abcdef12345678'

describe('classifyToken', () => {
  it('knows a listed contract, whatever the case of the address', () => {
    expect(classifyToken('base', { id: USDC.toLowerCase(), symbol: 'USDC', name: null }).kind).toBe('known')
  })

  it('suspects a copy of a known symbol at another address', () => {
    const result = classifyToken('base', { id: OTHER, symbol: 'USDC', name: 'USD Coin' })

    expect(result.kind).toBe('suspect')
    expect(result.warnings).toContain('copy')
  })

  it('leaves what it cannot confirm as unverified', () => {
    expect(classifyToken('base', { id: OTHER, symbol: 'openAI', name: null }).kind).toBe('unverified')
  })
})
