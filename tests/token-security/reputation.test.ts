import { describe, expect, it } from 'bun:test'
import { withReputation } from '../../server/token-security/reputation.js'
import type { TokenSecuritySummary } from '../../src/shared/networkData.js'

const CONTRACT = '0x1234567890abcdef1234567890abcdef12345678'
const technical: TokenSecuritySummary = { status: 'recognized', checkedAt: '2026-12-26T00:00:00.000Z', findings: [] }

function check(body: unknown) {
  const fetchImpl = (() => Promise.resolve(new Response(JSON.stringify(body)))) as unknown as typeof fetch
  return withReputation('base', CONTRACT, Promise.resolve(technical), fetchImpl)
}

const report = (fields: Record<string, unknown>) => ({ code: 1, result: { [CONTRACT]: fields } })

// [fixture] Made up answers in the shape of the GoPlus API.
describe('withReputation', () => {
  it('marks a reported risk as suspicious, even on a trust list', async () => {
    const result = await check(report({ is_honeypot: '1', trust_list: '1' }))

    expect(result.status).toBe('suspicious')
    expect(result.findings.map((item) => item.code)).toContain('reputation_is_honeypot')
  })

  it('tells a trusted token from one with no report', async () => {
    const trusted = await check(report({ trust_list: '1' }))
    const plain = await check(report({ is_honeypot: '0' }))
    const missing = await check({ code: 1, result: {} })

    expect(trusted.findings[0].code).toBe('reputation_trusted')
    expect(plain.findings[0].code).toBe('reputation_no_report')
    expect(missing.findings[0].code).toBe('reputation_unknown')
  })

  it('says the source failed instead of reporting a clean result', async () => {
    const result = await check({ code: 4029 })

    expect(result.findings[0].code).toBe('inspection_provider_unavailable')
  })
})
