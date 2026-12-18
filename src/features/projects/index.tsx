import { Link } from '@/app/router'
import { CopyButton, ExplorerLink, Notice } from '@/features/wallets/parts'
import { IntelligenceGate, CoverageNote, EmptyNote, OpenFinding } from '@/features/intelligence/ui'
import { findingTitle } from '@/features/intelligence/describe'
import { useIntelligence } from '@/features/intelligence/useIntelligence'
import { formattersFor } from '@/features/wallets/format'
import { T, useI18n } from '@/lib/i18n'
import { shortAddress } from '@/shared/address'
import type { ContractView, FindingView } from '@/shared/intelligence/product/types'
import type { ApiMeta, OverviewData } from '@/shared/intelligence/product/types'
import { Card } from '@/ui/Card'

const ROLE = { 'call-target': T('Called by this wallet'), token: T('Token contract') } as const

function Evolution({ contract }: { contract: ContractView }) {
  const { t } = useI18n()
  if ('unavailable' in contract.evolution) {
    return <p className="text-xs" style={{ color: 'var(--subtle)' }}>{contract.evolution.unavailable === 'too-few-calls' ? t('Change over time is not shown: fewer than five calls are loaded.') : t('Change over time is not shown: the calls cover fewer than three days.')}</p>
  }
  const days = contract.evolution.byDay
  const max = Math.max(...days.map((d) => d.calls))
  return (
    <div>
      <p className="mb-1 text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{t('Calls per day (UTC), loaded history only')}</p>
      <ul className="space-y-0.5">
        {days.map((d) => (
          <li key={d.day} className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--ink-2)' }}>
            <span className="w-24 shrink-0">{d.day}</span>
            <span className="h-2 rounded-full" style={{ width: `${Math.max(4, Math.round((d.calls / max) * 100))}%`, maxWidth: '60%', background: 'var(--accent)' }} aria-hidden="true" />
            <span>{d.calls}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function ContractCard({ contract, findings }: { contract: ContractView; findings: Map<string, FindingView> }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const methods = Object.entries(contract.methods).sort((a, b) => b[1] - a[1])
  return (
    <li className="glass-inner space-y-3 rounded-2xl px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Unknown contract')}</p>
        <span className="mono text-xs" title={contract.address} style={{ color: 'var(--ink-2)' }}>{shortAddress(contract.address)}</span>
        <CopyButton value={contract.address} label={t('Copy the contract address')} />
        <ExplorerLink url={contract.explorerUrl} label={t('Open the contract in the explorer')} />
        {contract.roles.map((r) => (
          <span key={r} className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>{t(ROLE[r])}</span>
        ))}
      </div>
      {contract.interactions > 0 && (
        <dl className="grid gap-2 text-xs sm:grid-cols-3">
          <div><dt style={{ color: 'var(--subtle)' }}>{t('Calls from this wallet')}</dt><dd className="font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{contract.interactions}{contract.failedInteractions > 0 ? ` (${t('{n} failed', { n: contract.failedInteractions })})` : ''}</dd></div>
          <div><dt style={{ color: 'var(--subtle)' }}>{t('First call')}</dt><dd className="tabular-nums" style={{ color: 'var(--ink)' }}>{f.time(contract.firstInteraction) || '-'}</dd></div>
          <div><dt style={{ color: 'var(--subtle)' }}>{t('Latest call')}</dt><dd className="tabular-nums" style={{ color: 'var(--ink)' }}>{f.time(contract.lastInteraction) || '-'}</dd></div>
        </dl>
      )}
      {methods.length > 0 && contract.interactions > 0 && (
        <p className="text-xs" style={{ color: 'var(--ink-2)' }}>
          {t('Methods reported by the indexer')}: {methods.map(([m, n]) => `${m || t('none reported')} ×${n}`).join(', ')}
        </p>
      )}
      {contract.interactions > 0 && <Evolution contract={contract} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {contract.interactions > 0 && (
          <Link to={`/wallets?q=${encodeURIComponent(contract.address)}#activity`} className="inline-flex min-h-10 items-center text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
            {t('Show its activity')}
          </Link>
        )}
        {contract.findings.map((id) => findings.get(id)).filter((x): x is FindingView => Boolean(x)).map((fv) => (
          <span key={fv.id} className="inline-flex flex-wrap items-center gap-1 text-xs" style={{ color: 'var(--ink-2)' }}>
            {findingTitle(fv.type, t)} <OpenFinding id={fv.id} />
          </span>
        ))}
        {contract.sessions.length > 0 && <span className="text-xs" style={{ color: 'var(--ink-2)' }}>{t('In {n} possible sessions', { n: contract.sessions.length })}</span>}
      </div>
    </li>
  )
}

interface ViewProps {
  data: OverviewData
  meta: ApiMeta
  refreshing: boolean
  onRefresh: () => void
}

/** The body of the page, with no hooks, so it can be drawn from fixtures. */
export function ProjectsView({ data, meta, refreshing, onRefresh }: ViewProps) {
  const { t } = useI18n()
  const findings = new Map(data.findings.map((x) => [x.id, x]))
  return (
    <>
      <Notice>{t('Meridian does not identify projects or protocols. Contracts are shown by address, as unknown, with only what this wallet\'s own activity shows about them. Nothing is linked by name or by closeness in time.')}</Notice>
      <Card title={t('Contracts in this wallet\'s activity')}>
        <div className="space-y-4">
          {data.contracts.length === 0 ? (
            <EmptyNote insufficient={false}>{t('No contracts appear in the loaded activity.')}</EmptyNote>
          ) : (
            <ul className="space-y-3">{data.contracts.map((c) => <ContractCard key={c.id} contract={c} findings={findings} />)}</ul>
          )}
          <CoverageNote meta={meta} onRefresh={onRefresh} refreshing={refreshing} />
        </div>
      </Card>
    </>
  )
}

/** The contracts the wallet's own activity touches. Nothing is named, ranked or linked to a project: only what the records show. */
export function Projects() {
  const t = useI18n().t
  const intel = useIntelligence()
  return (
    <section aria-labelledby="projects-title" className="space-y-4">
      <h1 id="projects-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Projects')}</h1>
      <IntelligenceGate state={intel.state} onRetry={() => void intel.refresh()}>
        {(ready) => <ProjectsView data={ready.data} meta={ready.meta} refreshing={ready.refreshing || intel.refreshing} onRefresh={() => void intel.refresh()} />}
      </IntelligenceGate>
    </section>
  )
}
