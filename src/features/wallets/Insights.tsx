import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { FindingPanel } from '@/features/intelligence/FindingPanel'
import { CoverageNote, EmptyNote, FindingCard, apiErrorText } from '@/features/intelligence/ui'
import type { IntelligenceState } from '@/features/intelligence/useIntelligence'
import { useI18n } from '@/lib/i18n'
import type { FindingView } from '@/shared/intelligence/product/types'
import type { Address } from '@/shared/wallet'
import { Card } from '@/ui/Card'

const SHOWN = 5

function List({ title, items, empty }: { title: string; items: FindingView[]; empty?: string }) {
  const { t } = useI18n()
  const [all, setAll] = useState(false)
  const visible = all ? items : items.slice(0, SHOWN)
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{title} <span className="font-normal tabular-nums" style={{ color: 'var(--subtle)' }}>({items.length})</span></h3>
      {items.length === 0 && empty ? <p className="text-sm" style={{ color: 'var(--muted)' }}>{empty}</p> : <ul className="space-y-2">{visible.map((f) => <FindingCard key={f.id} finding={f} />)}</ul>}
      {items.length > SHOWN && (
        <button type="button" onClick={() => setAll(!all)} className="min-h-10 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
          {all ? t('Show fewer') : t('Show all {n}', { n: items.length })}
        </button>
      )}
    </div>
  )
}

/**
 * What the records suggest about the activity: possible sessions, patterns and other findings, each as a fact, an interpretation
 * or a hypothesis. It is independent of the rest of the page: if the analysis is loading or fails, the balance, tokens and
 * history above and below are still there.
 */
export function Insights({ state, address, findingId, onClose, onRetry, onRefresh, refreshing }: { state: IntelligenceState; address: Address; findingId: string | null; onClose: () => void; onRetry: () => void; onRefresh: () => void; refreshing: boolean }) {
  const { t } = useI18n()
  return (
    <div id="insights" className="scroll-mt-4 space-y-4">
      {findingId && <FindingPanel address={address} id={findingId} onClose={onClose} />}
      {state.kind === 'loading' && (
        <Card title={t('What the records suggest')}>
          <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }} role="status" aria-live="polite">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('Reading the activity for patterns...')}
          </p>
        </Card>
      )}
      {state.kind === 'error' && (
        <Card title={t('What the records suggest')}>
          <div role="alert" className="space-y-2 text-sm" style={{ color: 'var(--ink-2)' }}>
            <p>{t('The analysis could not be built: {reason} The balance, tokens and history are not affected.', { reason: t(apiErrorText(state.code)) })}</p>
            <button type="button" onClick={onRetry} className="glass-inner min-h-10 rounded-full px-4 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Try again')}</button>
          </div>
        </Card>
      )}
      {state.kind === 'ready' && (
        <Card title={t('What the records suggest')} description={t('Possible sessions, patterns and other findings, each marked as a fact, an interpretation or a hypothesis. Every transaction below is still listed on its own.')}>
          <div className="space-y-5">
            <CoverageNote meta={state.meta} onRefresh={onRefresh} refreshing={refreshing || state.refreshing} />
            {state.data.findings.filter((f) => f.category === 'session' || f.category === 'pattern' || f.category === 'anomaly' || f.type === 'value-moved-with-named-call').length === 0 ? (
              <EmptyNote insufficient={state.meta.coverage.sample === 'insufficient'}>{t('No sessions, patterns or unusual activity were found in the loaded history.')}</EmptyNote>
            ) : (
              <>
                <List title={t('Possible sessions')} items={state.data.findings.filter((f) => f.category === 'session')} empty={t('No sessions were found.')} />
                <List title={t('Patterns and other findings')} items={state.data.findings.filter((f) => f.category === 'pattern' || f.category === 'anomaly' || f.type === 'value-moved-with-named-call')} empty={t('No patterns were found.')} />
              </>
            )}
          </div>
        </Card>
      )}
    </div>
  )
}
