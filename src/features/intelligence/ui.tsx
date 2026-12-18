import type { ReactNode } from 'react'
import { ConnectKitButton } from 'connectkit'
import { useSwitchChain } from 'wagmi'
import { useState } from 'react'
import { AlertTriangle, ArrowRight, Database, HelpCircle, Lightbulb, Loader2, RefreshCw } from 'lucide-react'
import { Link } from '@/app/router'
import { DisconnectedState, LoadingState, UnsupportedNetworkState } from '@/features/wallets/StateViews'
import { formattersFor } from '@/features/wallets/format'
import { Notice } from '@/features/wallets/parts'
import { T, useI18n } from '@/lib/i18n'
import type { ApiMeta, FindingView } from '@/shared/intelligence/product/types'
import { SUPPORTED_CHAIN } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { CONTEXT_HELP, CONTEXT_LABEL, EPISTEMIC_HELP, EPISTEMIC_LABEL, LEVEL_LABEL, findingSummary, findingTitle, type Tr } from './describe'
import type { IntelligenceState } from './useIntelligence'

const EPISTEMIC_ICON = { fact: Database, interpretation: Lightbulb, hypothesis: HelpCircle } as const
const EPISTEMIC_COLOR = { fact: 'var(--ink-2)', interpretation: 'var(--accent)', hypothesis: 'var(--subtle)' } as const

/** What kind of statement this is. Always shown with its words, never by colour alone. */
export function EpistemicBadge({ epistemic, tr }: { epistemic: FindingView['epistemic']; tr?: Tr }) {
  const { t: own } = useI18n()
  const t = tr ?? own
  const Icon = EPISTEMIC_ICON[epistemic]
  return (
    <span title={t(EPISTEMIC_HELP[epistemic])} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: EPISTEMIC_COLOR[epistemic] }}>
      <Icon className="size-3" aria-hidden="true" />
      {t(EPISTEMIC_LABEL[epistemic])}
    </span>
  )
}

/** The confidence level the rules derived. It is a level from checkable criteria, not a probability. */
export function LevelBadge({ level, tr }: { level: 'high' | 'medium' | 'low' | null; tr?: Tr }) {
  const { t: own } = useI18n()
  const t = tr ?? own
  if (!level) return null
  return (
    <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
      {t('Confidence: {level}', { level: t(LEVEL_LABEL[level]) })}
    </span>
  )
}

/** A finding in a list: the same title, sentence, kind and confidence in every module. */
export function FindingCard({ finding, tr, action }: { finding: FindingView; tr?: Tr; action?: ReactNode }) {
  const { t: own, lang } = useI18n()
  const t = tr ?? own
  const when = finding.lastActivityAt ? formattersFor(lang).time(finding.lastActivityAt) : null
  return (
    <li className="glass-inner rounded-2xl px-4 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <EpistemicBadge epistemic={finding.epistemic} tr={tr} />
        <LevelBadge level={finding.confidence?.level ?? null} tr={tr} />
        {finding.attributes.role === 'context' && (
          <span title={t(CONTEXT_HELP)} className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--subtle)' }}>{t(CONTEXT_LABEL)}</span>
        )}
      </div>
      <p className="mt-2 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{findingTitle(finding.type, t)}</p>
      <p className="mt-1 text-sm leading-relaxed" style={{ color: 'var(--ink-2)' }}>{findingSummary(finding, t)}</p>
      {finding.consolidation && (
        <details className="mt-1">
          <summary className="min-h-9 cursor-pointer py-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>{t('Stands for {n} similar findings ({records} records in all)', { n: finding.consolidation.size, records: finding.consolidation.records })}</summary>
          <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('They are grouped only to read less. Each one keeps its own evidence, and every transaction is still its own record.')}</p>
          <ul className="mt-1 flex flex-wrap gap-2">
            {finding.consolidation.ids.map((id, i) => (
              <li key={id}><Link to={`/wallets?finding=${encodeURIComponent(id)}#insights`} className="glass-inner inline-flex min-h-9 items-center rounded-full px-3 text-xs font-semibold" style={{ color: 'var(--ink)' }}>{t('Finding {n}', { n: i + 1 })}</Link></li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
          {t('{n} records', { n: finding.records.length })}
          {when ? ` · ${t('latest {time}', { time: when })}` : ''}
        </p>
        {action ?? <OpenFinding id={finding.id} tr={tr} />}
      </div>
    </li>
  )
}

/** Opens a finding with its evidence. Every module links to the same place, so a finding is the same wherever it is opened. */
export function OpenFinding({ id, tr }: { id: string; tr?: Tr }) {
  const { t: own } = useI18n()
  const t = tr ?? own
  return (
    <Link to={`/wallets?finding=${encodeURIComponent(id)}#insights`} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]" style={{ color: 'var(--accent)' }}>
      {t('See the evidence')} <ArrowRight className="size-3.5" aria-hidden="true" />
    </Link>
  )
}

const PARTIAL_TEXT = {
  unavailable: T('could not be read'),
  'refresh-failed': T('could not be updated; what is shown is older'),
  'stale-reading': T('is the last reading that worked'),
  'history-incomplete': T('older history may exist'),
} as const
const SECTION_TEXT = { nativeBalance: T('The balance'), tokens: T('The tokens'), activity: T('The activity'), context: T('The analysis') } as const

/** How much the analysis covers and how old it is. Shown with every intelligence view, because it limits every conclusion. */
export function CoverageNote({ meta, onRefresh, refreshing }: { meta: ApiMeta; onRefresh?: () => void; refreshing?: boolean }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const stale = meta.freshness !== 'fresh'
  return (
    <div className="space-y-2">
      <p className="text-xs leading-relaxed" style={{ color: 'var(--subtle)' }}>
        {t('Based on {n} records (the analysis covers at most {max}, the most recent ones). Analysed {time}.', { n: meta.coverage.activities, max: meta.coverage.maxActivities, time: f.time(meta.analyzedAt) })}{' '}
        {meta.coverage.historyComplete ? t('The loaded history is known to be complete.') : t('Older activity may exist and is not analysed.')}{' '}
        {t('It is updated when you refresh, not live.')}
      </p>
      {stale && <Notice tone="warning">{t('This analysis has not been confirmed recently and may be out of date.')}</Notice>}
      {meta.partial.filter((p) => p.code !== 'history-incomplete').map((p) => (
        <Notice key={`${p.section}-${p.code}`} tone="warning">
          {t(SECTION_TEXT[p.section])} {t(PARTIAL_TEXT[p.code])}.
        </Notice>
      ))}
      {onRefresh && (
        <button type="button" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing} className="glass-inner inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-60" style={{ color: 'var(--ink)' }}>
          {refreshing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
          {refreshing ? t('Refreshing...') : t('Refresh')}
        </button>
      )}
    </div>
  )
}

const API_ERROR_TEXT: Record<string, string> = {
  sources_unavailable: T('The data sources could not be read and nothing older is held for this wallet.'),
  knowledge_unavailable: T('The analysis is not available right now.'),
  rate_limited: T('Too many requests. Try again in a minute.'),
  unsupported_chain: T('Only Base Sepolia is supported.'),
  invalid_address: T('The wallet address is not valid.'),
  provider_unavailable: T('The server could not be reached.'),
  internal_error: T('Something went wrong on the server.'),
}
export const apiErrorText = (code: string): string => API_ERROR_TEXT[code] ?? T('Something went wrong. Try again.')

/**
 * Every intelligence module starts here: it shows the right screen when there is no wallet, the wrong network, a load in
 * progress or an error, and calls `children` only when there is an analysis. A failure in one module never stops another:
 * each reads the shared analysis on its own.
 */
export function IntelligenceGate({ state, onRetry, children }: { state: IntelligenceState; onRetry: () => void; children: (ready: Extract<IntelligenceState, { kind: 'ready' }>) => ReactNode }) {
  const { t } = useI18n()
  const { switchChain, isPending } = useSwitchChain()
  const [switchFailed, setSwitchFailed] = useState(false)
  if (state.kind === 'disconnected')
    return (
      <DisconnectedState>
        <ConnectKitButton />
      </DisconnectedState>
    )
  if (state.kind === 'unsupported-network')
    return <UnsupportedNetworkState chainId={state.chainId} switching={isPending} failed={switchFailed} onSwitch={() => switchChain({ chainId: SUPPORTED_CHAIN.id }, { onError: () => setSwitchFailed(true), onSuccess: () => setSwitchFailed(false) })} />
  if (state.kind === 'loading') return <LoadingState />
  if (state.kind === 'error')
    return (
      <Card title={t('Could not build the analysis')}>
        <div role="alert" className="flex items-start gap-3 text-sm" style={{ color: 'var(--ink-2)' }}>
          <AlertTriangle className="mt-0.5 size-5 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />
          <div className="space-y-3">
            <p>{t(apiErrorText(state.code))}</p>
            <button type="button" onClick={onRetry} className="glass-inner min-h-11 rounded-full px-5 text-sm font-semibold" style={{ color: 'var(--ink)' }}>
              {t('Try again')}
            </button>
          </div>
        </div>
      </Card>
    )
  return <>{children(state)}</>
}

/** Why a list is empty when the reason is the size of the sample and not the absence of anything. */
export function EmptyNote({ insufficient, children }: { insufficient: boolean; children: ReactNode }) {
  const { t } = useI18n()
  return (
    <p className="text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>
      {insufficient ? t('There is not enough loaded history to compare against, so nothing is reported. This is not a finding about the wallet.') : children}
    </p>
  )
}
