import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Circle, Loader2, X } from 'lucide-react'
import { Link } from '@/app/router'
import { ExplorerLink } from '@/features/wallets/parts'
import { formattersFor } from '@/features/wallets/format'
import { T, useI18n } from '@/lib/i18n'
import { shortAddress } from '@/shared/address'
import { fetchFindingDetail } from '@/services/intelligence'
import type { FindingDetail } from '@/shared/intelligence/product/types'
import type { Address } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { EPISTEMIC_HELP, EPISTEMIC_LABEL, findingSummary, findingTitle, type Tr } from './describe'
import { EpistemicBadge, LevelBadge, apiErrorText } from './ui'
import { ApiError } from '@/services/api'

const WEIGHT = { required: T('Required'), supporting: T('Strengthens it'), unverifiable: T('Cannot be checked from the records') } as const

/** A short name for every check the rules make, so a person can read why a level is what it is. */
const CRITERIA: Record<string, string> = {
  'method-name-exact': T('The method name matches exactly'),
  'recipient-is-contract': T('The recipient is a contract'),
  'transaction-succeeded': T('The transaction succeeded'),
  'arguments-decoded': T('The arguments were decoded'),
  'contract-semantics-verified': T('What the contract really does is verified'),
  'same-transaction': T('Same transaction'),
  'wallet-is-sender': T('Started by the wallet'),
  'outgoing-movement-observed': T('Assets leaving the wallet are recorded'),
  'movement-purpose-verified': T('The reason for the movement is known'),
  'same-wallet-and-network': T('Same wallet and network'),
  'spender-is-target-contract': T('The approved spender is the contract called next'),
  'approval-succeeded': T('The approval succeeded'),
  'operation-within-window': T('The call came within an hour of the approval'),
  'approved-token-moved-in-operation': T('The approved token left the wallet in the call'),
  'operation-succeeded': T('The call succeeded'),
  'same-contract': T('Same contract'),
  'same-method-name': T('Same method name'),
  'consecutive-without-other-wallet-transactions': T('No other transaction from the wallet in between'),
  'consecutive-without-other-outgoing-transfers': T('No other outgoing transfer in between'),
  'gaps-measured-and-within-limit': T('Each gap is known and within 30 minutes'),
  'three-or-more-calls': T('At least three calls'),
  'five-or-more-transactions': T('At least five transactions'),
  'five-or-more-transfers': T('At least five transfers'),
  'all-succeeded': T('Every call succeeded'),
  'shared-purpose-shown': T('A shared purpose is shown by the records'),
  'same-recipient': T('Same recipient'),
  'sample-large-enough': T('There is enough history'),
  'sample-adequate': T('The history is large enough for stronger rules'),
  'history-complete': T('The loaded history is known to be complete'),
  'at-least-three-calls': T('At least three calls'),
  'at-least-three-occurrences': T('At least three occurrences'),
  'history-spans-three-days': T('The history spans at least three days'),
  'share-at-least-half': T('At least half of the activity'),
  'absent-in-older-half': T('Absent from the older half'),
  'majority-of-newer-half': T('Most of the newer half'),
  'failure-share-moved-by-threshold': T('The share of failures moved a lot'),
  'cause-determinable': T('The cause can be known from the records'),
  'volume-explains-nothing': T('Volume alone shows a purpose'),
  'hour-has-five-or-more': T('At least five transactions in the hour'),
  'at-least-three-times-typical': T('At least three times a typical hour'),
  'baseline-of-ten-active-hours': T('At least ten active hours to compare with'),
  'ten-or-more-valued-transactions': T('At least ten transactions with a value'),
  'more-than-ten-times-typical': T('More than ten times the typical value'),
  'five-or-more-failures-in-hour': T('At least five failures in the hour'),
  'half-or-more-failed': T('Half or more of the hour failed'),
  'failures-rare-elsewhere': T('Failures are rare in the rest of the history'),
}

const LINK_TEXT: Record<string, string> = {
  'approval-spender-is-target': T('The approved spender is the contract called next (stated by the records)'),
  'same-contract-same-method-consecutive': T('Same contract and method, in a row, no other transaction in between'),
  'same-contract-consecutive': T('Same contract, in a row, no other transaction in between'),
  'same-recipient-consecutive': T('Same recipient, in a row, no other transfer in between'),
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--subtle)' }}>{title}</h3>
      <div className="mt-1.5 text-sm" style={{ color: 'var(--ink-2)' }}>{children}</div>
    </div>
  )
}

/** The whole story of one finding: what it says, how sure it is and why, what it rests on, what it does not show. */
export function FindingPanel({ address, id, onClose, tr }: { address: Address; id: string; onClose: () => void; tr?: Tr }) {
  const { t: own, lang } = useI18n()
  const t = tr ?? own
  const f = formattersFor(lang)
  const query = useQuery({ queryKey: ['finding', address.toLowerCase(), id], queryFn: () => fetchFindingDetail(address, id), staleTime: 60_000, retry: false })
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <h2 className="display text-lg font-semibold" style={{ color: 'var(--ink)' }}>{query.data ? findingTitle(query.data.data.finding.type, t) : t('Finding')}</h2>
        <button type="button" onClick={onClose} aria-label={t('Close')} className="inline-flex size-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]" style={{ color: 'var(--subtle)' }}>
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {query.isPending && (
        <p className="mt-3 flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }} role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('Loading the evidence...')}
        </p>
      )}
      {query.isError && (
        <p className="mt-3 text-sm" role="alert" style={{ color: 'var(--danger)' }}>
          {query.error instanceof ApiError && query.error.code === 'not_found' ? t('This finding is no longer part of the analysis. It may have changed since the link was made.') : t(apiErrorText(query.error instanceof ApiError && query.error.code ? query.error.code : 'unknown'))}
        </p>
      )}
      {query.data && <PanelBody detail={query.data.data} t={t} f={f} />}
    </Card>
  )
}

function PanelBody({ detail, t, f }: { detail: FindingDetail; t: Tr; f: ReturnType<typeof formattersFor> }) {
  const finding = detail.finding
  return (
    <div className="mt-3 space-y-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <EpistemicBadge epistemic={finding.epistemic} tr={t} />
        <LevelBadge level={finding.confidence?.level ?? null} tr={t} />
      </div>
      <p className="text-sm leading-relaxed" style={{ color: 'var(--ink)' }}>{findingSummary(finding, t)}</p>
      <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t(EPISTEMIC_HELP[finding.epistemic])} ({t(EPISTEMIC_LABEL[finding.epistemic])})</p>

      {finding.session && (
        <p role="note" className="rounded-2xl px-4 py-3 text-sm" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
          {t('Belonging to the same possible session does not show a shared intention. Each transaction below is still its own record, listed in the activity.')}
        </p>
      )}

      {finding.confidence && (
        <Section title={t('Why this level')}>
          <ul className="space-y-1">
            {detail.criteria.map((c) => (
              <li key={c.id} className="flex items-start gap-2">
                {c.met ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--success)' }} aria-hidden="true" /> : <Circle className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--subtle)' }} aria-hidden="true" />}
                <span>
                  {CRITERIA[c.id] ? t(CRITERIA[c.id]) : c.id} <span className="text-xs" style={{ color: 'var(--subtle)' }}>· {t(WEIGHT[c.weight as keyof typeof WEIGHT] ?? c.weight)} · {c.met ? t('met') : t('not met')}</span>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {finding.session && finding.session.links.length > 0 && (
        <Section title={t('How the transactions were linked')}>
          <ul className="list-disc space-y-1 pl-5">
            {[...new Set(finding.session.links.map((l) => l.kind))].map((kind) => (
              <li key={kind}>{LINK_TEXT[kind] ? t(LINK_TEXT[kind]) : kind}</li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={finding.session ? t('Transactions in this possible session (oldest first)') : t('Records it rests on')}>
        <ul className="space-y-1.5">
          {detail.records.map((r) => (
            <li key={r.entity} className="glass-inner flex items-center gap-2 rounded-xl px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                  {r.type === 'event' ? t('Transfer event') : t('Transaction')}
                  {r.method ? ` · ${r.method}` : ''}
                  {r.amountRaw && r.amountSymbol && r.type === 'event' ? ` · ${f.amount(r.amountRaw, r.amountDecimals) ?? r.amountRaw} ${r.amountSymbol}` : ''}
                </span>
                <span className="block truncate text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
                  <span className="mono">{shortAddress(r.hash)}</span>
                  {r.timestamp ? ` · ${f.time(r.timestamp)}` : ''} · {r.status === 'success' ? t('Completed') : r.status === 'failed' ? t('Failed') : r.status === 'pending' ? t('Pending') : t('Status unknown')}
                </span>
              </span>
              <Link to={`/wallets?q=${encodeURIComponent(r.hash)}#activity`} className="inline-flex min-h-10 items-center text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
                {t('Show in the activity')}
              </Link>
              <ExplorerLink url={r.explorerUrl} label={t('Open the transaction in the explorer')} />
            </li>
          ))}
        </ul>
        {detail.unavailable.length > 0 && <p className="mt-2 text-xs" style={{ color: 'var(--subtle)' }}>{t('{n} records could not be shown here.', { n: detail.unavailable.length })}</p>}
      </Section>

      {finding.consolidatedInto && (
        <p className="text-xs" style={{ color: 'var(--subtle)' }}>
          {t('This finding is grouped with similar ones.')} <Link to={`/wallets?finding=${encodeURIComponent(finding.consolidatedInto)}#insights`} className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('See the group')}</Link>
        </p>
      )}

      {finding.limitations.length > 0 && (
        <Section title={t('What this does not show')}>
          <ul className="list-disc space-y-1 pl-5">{finding.limitations.map((l) => <li key={l}>{t(l)}</li>)}</ul>
        </Section>
      )}
      {finding.missing.length > 0 && (
        <Section title={t('What is missing')}>
          <ul className="list-disc space-y-1 pl-5">{finding.missing.map((m) => <li key={m}>{t(m)}</li>)}</ul>
        </Section>
      )}

      {detail.related.length > 0 && (
        <Section title={t('Related findings')}>
          <ul className="flex flex-wrap gap-2">
            {detail.related.map((r) => (
              <li key={r.id}>
                <Link to={`/wallets?finding=${encodeURIComponent(r.id)}#insights`} className="glass-inner inline-flex min-h-9 items-center rounded-full px-3 text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                  {findingTitle(r.type, t)}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="text-xs" style={{ color: 'var(--subtle)' }}>
        {t('Rule {rule} (version {version}). First seen in analysis {first}.', { rule: finding.rule.id, version: finding.rule.version, first: finding.firstSeenRevision })}
        {detail.alertId ? ` ${t('It also appears under Alerts.')}` : ''}
        {detail.discoveryId ? ` ${t('It also appears under Discover.')}` : ''}
      </p>
    </div>
  )
}
