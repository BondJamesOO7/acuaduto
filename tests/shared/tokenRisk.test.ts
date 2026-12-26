import { describe, expect, it } from 'bun:test'
import { tokenWarnings } from '../../src/shared/tokenRisk.js'

describe('tokenWarnings', () => {
  it('flags names that carry a link, a contact or a lure', () => {
    for (const name of [
      'OriginEther rewards on https://stkether.org',
      'Telegram @TronVanity88_bot',
      'nokyc.vip to noKYC Private Crypto Swap',
      'ETH Ticket on claim.origin-protocol.com',
      'TRUMP | t.ly/TRUMP | *Claim within 7 days',
    ]) {
      expect(tokenWarnings({ symbol: name, name: null }).length).toBeGreaterThan(0)
    }
  })

  it('flags letters that imitate Latin ones', () => {
    expect(tokenWarnings({ symbol: 'US\u0414C', name: null })).toContain('lookalike')
  })

  it('does not flag plain names, which is not the same as calling them safe', () => {
    for (const name of ['BASED', 'USD Coin', 'PANDA', 'openAI', 'Wrapped Ether']) {
      expect(tokenWarnings({ symbol: name, name })).toHaveLength(0)
    }
  })
})
