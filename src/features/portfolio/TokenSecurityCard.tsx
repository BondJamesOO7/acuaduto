import { useCallback, useEffect, useState } from 'react'
import { T, useI18n } from '@/lib/i18n'
import { fetchTokenSecurity } from '@/services/network'
import type { TokenCheckNetwork, TokenSecuritySummary } from '@/shared/networkData'
import { Card } from '@/ui/Card'

const STATUS_TEXT: Record<TokenSecuritySummary['status'], string> = {
  recognized: T('Basic information was read from the contract'),
  unrecognized: T('No token contract was recognized'),
  suspicious: T('Something needs attention'),
  inconclusive: T('The check could not reach a conclusion'),
}

const FINDING_TEXT: Record<string, string> = {
  reputation_is_honeypot: T('GoPlus reports that this token may not be sellable (honeypot)'),
  reputation_cannot_buy: T('GoPlus reports that this token cannot be bought'),
  reputation_cannot_sell_all: T('GoPlus reports that holders cannot sell all of it'),
  reputation_honeypot_with_same_creator: T('GoPlus reports that its creator has made honeypot tokens'),
  reputation_is_airdrop_scam: T('GoPlus reports an airdrop scam'),
  reputation_fake_token: T('GoPlus reports that it imitates another token'),
  reputation_high_sell_tax: T('GoPlus reports that half or more is lost as tax when selling'),
  reputation_trusted: T('This token is on the GoPlus trust list'),
  reputation_no_report: T('GoPlus reports no risk, but the token is not verified'),
  reputation_unknown: T('GoPlus has no record of this token. It is not verified'),
  contract_code_present: T('There is a contract at this address'),
  contract_code_missing: T('There is no contract at this address on this network'),
  erc20_name_available: T('The contract gives a name, chosen by its creator'),
  erc20_symbol_available: T('The contract gives a symbol, which other tokens can copy'),
  erc20_decimals_valid: T('The number of decimals can be read'),
  erc20_decimals_unavailable: T('The number of decimals could not be read'),
  erc20_decimals_out_of_range: T('The number of decimals is outside the valid range'),
  erc20_metadata_incomplete: T('The name or the symbol is missing'),
  network_mismatch: T('The source answered for another network, so nothing was checked'),
  invalid_contract_address: T('The contract address is not valid'),
  invalid_asset_identifier: T('The contract address is not valid'),
  inspection_rpc_unavailable: T('A source did not answer. Try again later'),
  inspection_provider_unavailable: T('A source did not answer. Try again later'),
  inspection_analyzer_unavailable: T('This network cannot be checked yet'),
}

type State = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error' } | { kind: 'done'; security: TokenSecuritySummary }

/** A check of one token contract, run only when asked for. It reports what was observed and never calls a token safe. */
export function TokenSecurityCard({ network, contract, autoStart = false }: { network: TokenCheckNetwork; contract: string; autoStart?: boolean }) {
  const { t } = useI18n()
  const [state, setState] = useState<State>({ kind: autoStart ? 'loading' : 'idle' })

  const request = useCallback(
    (): Promise<State> =>
      fetchTokenSecurity(network, contract).then(
        (response): State => {
          const security = response.results[0]?.security
          return security ? { kind: 'done', security } : { kind: 'error' }
        },
        (): State => ({ kind: 'error' }),
      ),
    [network, contract],
  )

  // Opened by a click that already asked for the check.
  useEffect(() => {
    if (autoStart) void request().then(setState)
  }, [autoStart, request])

  const check = async () => {
    setState({ kind: 'loading' })
    setState(await request())
  }

  return (
    <Card title={t('Contract check')} description={t('A few basic checks on the token contract. It does not show that a token is safe, audited or possible to sell.')}>
      {state.kind === 'done' && (
        <div className="mb-3 space-y-2 text-sm">
          <p className="font-semibold" style={{ color: 'var(--ink)' }}>{t(STATUS_TEXT[state.security.status])}</p>
          <ul className="list-disc space-y-1 pl-5" style={{ color: 'var(--ink-2)' }}>
            {state.security.findings.map((f) => <li key={f.code}>{t(FINDING_TEXT[f.code] ?? f.title)}</li>)}
          </ul>
          <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Reputation data: GoPlus Security. A report can be wrong or missing.')}</p>
        </div>
      )}
      {state.kind === 'error' && <p role="alert" className="mb-3 text-sm" style={{ color: 'var(--ink-2)' }}>{t('The check could not be done now. Try again later.')}</p>}
      <button type="button" disabled={state.kind === 'loading'} onClick={() => void check()} className="min-h-11 rounded-full px-4 text-sm font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink)' }}>
        {state.kind === 'loading' ? t('Checking...') : t('Check this contract')}
      </button>
    </Card>
  )
}
