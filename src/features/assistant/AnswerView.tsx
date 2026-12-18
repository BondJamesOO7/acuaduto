import { Link } from '@/app/router'
import { LEVEL_LABEL, findingSummary, findingTitle, type Tr } from '@/features/intelligence/describe'
import { EpistemicBadge } from '@/features/intelligence/ui'
import { formattersFor } from '@/features/wallets/format'
import { T, type Lang } from '@/lib/i18n'
import type { FindingView } from '@/shared/intelligence/product/types'
import type { Conclusion, ReasoningResult } from '@/shared/intelligence/reasoning/types'

const CATEGORY = { observation: T('Fact'), interpretation: T('Interpretation'), hypothesis: T('Hypothesis'), conflict: T('Conflict between sources'), 'insufficient-evidence': T('Not enough evidence') } as const
const GENERATIVE_NOTE: Record<string, string> = {
  unavailable: T('AI generation is not available here, so this answer comes from fixed rules applied to the findings.'),
  'budget-exhausted': T('The AI usage limit was reached, so this answer comes from fixed rules.'),
  'input-too-large': T('The question needed more context than the AI limit allows, so this answer comes from fixed rules.'),
  timeout: T('The AI took too long, so this answer comes from fixed rules.'),
  'provider-error': T('The AI could not be reached, so this answer comes from fixed rules.'),
  'invalid-output': T('The AI answer did not pass the checks against the findings and was discarded, so this answer comes from fixed rules.'),
}

/** One conclusion: its kind, its confidence, what it says, and where its evidence is. Wording follows the language of the question. */
function ConclusionView({ c, findings, tr, onExplain }: { c: Conclusion; findings: Map<string, FindingView>; tr: Tr; onExplain: (id: string) => void }) {
  const only = c.references.length === 1 ? findings.get(c.references[0]) : undefined
  // A deterministic statement is the engine's English; when it is about one known finding, say it in the question's language.
  const statement = only && !c.statement.startsWith('Possible, not confirmed') ? findingSummary(only, tr) : only ? `${tr('Possible, not confirmed:')} ${findingSummary(only, tr)}` : c.statement
  const epistemic = c.category === 'observation' ? 'fact' : c.category === 'interpretation' || c.category === 'hypothesis' ? c.category : null
  return (
    <li className="glass-inner space-y-1.5 rounded-2xl px-4 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {epistemic ? <EpistemicBadge epistemic={epistemic} tr={tr} /> : <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>{tr(CATEGORY[c.category])}</span>}
        <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
          {c.confidence.level === 'none' ? tr('No confidence level') : tr('Confidence: {level}', { level: tr(LEVEL_LABEL[c.confidence.level]) })}
        </span>
      </div>
      {only && <p className="text-xs font-semibold" style={{ color: 'var(--ink)' }}>{findingTitle(only.type, tr)}</p>}
      <p className="text-sm leading-relaxed" style={{ color: 'var(--ink)' }}>{statement}</p>
      <div className="flex flex-wrap items-center gap-x-4">
        {c.references.slice(0, 3).map((id) => (
          <Link key={id} to={`/wallets?finding=${encodeURIComponent(id)}#insights`} className="inline-flex min-h-10 items-center text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
            {tr('See the evidence')}
          </Link>
        ))}
        {c.references[0] && (
          <button type="button" onClick={() => onExplain(c.references[0])} className="inline-flex min-h-10 items-center text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
            {tr('Explain this')}
          </button>
        )}
      </div>
      {(c.limitations.length > 0 || c.missing.length > 0) && (
        <details>
          <summary className="min-h-9 cursor-pointer py-1.5 text-xs font-semibold" style={{ color: 'var(--accent)' }}>{tr('Limits and what is missing')}</summary>
          <ul className="list-disc space-y-1 pl-5 text-xs" style={{ color: 'var(--ink-2)' }}>
            {[...c.limitations, ...c.missing].map((x) => <li key={x}>{tr(x)}</li>)}
          </ul>
        </details>
      )}
    </li>
  )
}

export function AnswerView({ result, findings, lang, tr, onExplain }: { result: ReasoningResult; findings: Map<string, FindingView>; lang: Lang; tr: Tr; onExplain: (id: string) => void }) {
  const a = result.answer
  const g = result.meta.generative
  return (
    <div className="space-y-3">
      <p className="text-xs" style={{ color: 'var(--subtle)' }}>
        {a.origin === 'generative' ? tr('Written by an AI model and checked against the findings.') : tr('Answered by fixed rules from the findings.')}
        {result.meta.cached ? ` ${tr('Reused from an earlier identical question.')}` : ''}
      </p>
      {a.status === 'insufficient' && <p className="text-sm" style={{ color: 'var(--ink)' }}>{tr('The records do not allow a conclusion yet.')}</p>}
      <ul className="space-y-2">{a.conclusions.map((c) => <ConclusionView key={c.id} c={c} findings={findings} tr={tr} onExplain={onExplain} />)}</ul>
      {a.origin === 'generative' && a.answer && <p className="text-sm leading-relaxed" style={{ color: 'var(--ink)' }}>{a.answer}</p>}
      {g.status !== 'used' && g.status !== 'not-needed' && GENERATIVE_NOTE[g.status] && <p className="text-xs" style={{ color: 'var(--subtle)' }}>{tr(GENERATIVE_NOTE[g.status])}</p>}
      {a.dataNotes.length > 0 && <p className="text-xs" style={{ color: 'var(--subtle)' }}>{a.dataNotes.map((n) => tr(n)).join(' ')}</p>}
      <p className="text-[11px] tabular-nums" style={{ color: 'var(--subtle)' }}>{formattersFor(lang).time(result.meta.generatedAt)}</p>
    </div>
  )
}

