import type { TokenSecurityFinding, TokenSecuritySummary } from '../../src/shared/networkData.js'

/**
 * What GoPlus Security reports about a token contract (free, keyless). Only the network and the contract are sent, never a
 * wallet address. A report is evidence from a third party; no report never means a token is safe.
 */
const CHAIN_IDS: Record<string, string> = { base: '8453', ethereum: '1', arbitrum: '42161', polygon: '137' }

/** Fields of the GoPlus answer where "1" reports a risk. */
const RISK_FLAGS = ['is_honeypot', 'cannot_buy', 'cannot_sell_all', 'honeypot_with_same_creator', 'is_airdrop_scam'] as const

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function finding(code: string, severity: TokenSecurityFinding['severity'], title: string): TokenSecurityFinding {
  return { code, severity, title, detail: 'Reported by GoPlus Security. Acuaduto does not verify it independently.' }
}

function readReport(report: Record<string, unknown>): TokenSecurityFinding[] {
  const risks = RISK_FLAGS.filter((flag) => report[flag] === '1').map((flag) => finding(`reputation_${flag}`, 'critical', 'Risk reported'))
  const fake = report.fake_token
  if (report.is_true_token === '0' || (isRecord(fake) && String(fake.value) === '1')) {
    risks.push(finding('reputation_fake_token', 'critical', 'Counterfeit reported'))
  }
  if (Number(report.sell_tax) >= 0.5) risks.push(finding('reputation_high_sell_tax', 'critical', 'Very high sell tax reported'))
  if (risks.length > 0) return risks
  return report.trust_list === '1'
    ? [finding('reputation_trusted', 'info', 'On the GoPlus trust list')]
    : [finding('reputation_no_report', 'info', 'No risk reported, not verified')]
}

async function fetchReputation(network: string, contract: string, fetchImpl: typeof fetch): Promise<TokenSecurityFinding[]> {
  try {
    const response = await fetchImpl(`https://api.gopluslabs.io/api/v1/token_security/${CHAIN_IDS[network]}?contract_addresses=${contract}`, {
      signal: AbortSignal.timeout(6000),
    })
    const body: unknown = await response.json()
    if (!response.ok || !isRecord(body) || body.code !== 1 || !isRecord(body.result)) throw new Error('bad answer')
    const report = body.result[contract.toLowerCase()]
    return isRecord(report) ? readReport(report) : [finding('reputation_unknown', 'info', 'No record, not verified')]
  } catch {
    // This code is the one the service does not cache, so the next request asks again.
    return [finding('inspection_provider_unavailable', 'warning', 'Reputation source unavailable')]
  }
}

/** Adds the reputation findings to the on-chain check. A reported risk makes the whole result "suspicious". */
export async function withReputation(
  network: string,
  contract: string,
  technical: Promise<TokenSecuritySummary>,
  fetchImpl: typeof fetch,
): Promise<TokenSecuritySummary> {
  const [summary, reputation] = await Promise.all([technical, fetchReputation(network, contract, fetchImpl)])
  const risky = reputation.some((item) => item.severity === 'critical')
  return { ...summary, status: risky ? 'suspicious' : summary.status, findings: [...reputation, ...summary.findings] }
}
