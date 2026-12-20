import { useMemo, useState } from 'react'
import { detectLanguage } from '@/features/assistant/language'
import { Link } from '@/app/router'
import { T, trIn, useI18n } from '@/lib/i18n'
import { Card } from '@/ui/Card'
import { answerFor, detectIntent, SUGGESTED, type Answer } from './ask'
import { exposureOf, forWallet } from './engine'
import { loadSettings, useSnapshots } from './snapshots'
import { includedOf, useWallets, walletsKey } from './store'
import { usePortfolio } from './usePortfolio'
import { useReport } from './useReport'

const BASED = T('Based on')
const CANNOT = T('What this cannot tell')
const UNKNOWN = T('I can answer these about your portfolio: which network holds most, the biggest assets, how much is in staking, what changed, concentration, and why the total changed.')

/**
 * Questions about the whole portfolio, answered from the reading itself with fixed rules (no model, nothing leaves the browser).
 * Every answer says what it rests on and what it cannot tell. It only reads: it cannot move funds, sign anything or change a delegation.
 */
export function AskPortfolio() {
  const { t, lang } = useI18n()
  const wallets = useWallets()
  const snapshots = useSnapshots()
  const key = walletsKey(wallets)
  const query = usePortfolio(wallets)
  const included = includedOf(wallets)
  const [scopeId, setScopeId] = useState<string>('all')
  const scopeWallet = included.find((w) => w.id === scopeId) ?? null
  const scopeKey = scopeWallet?.id ?? null
  const data = query.data
  const scoped = data ? forWallet(data, scopeKey) : null
  const settings = useMemo(() => loadSettings(), [])
  const report = useReport(query.data ?? null, snapshots, key, settings)
  const exposure = scoped ? exposureOf(scoped) : null
  const [text, setText] = useState('')
  const [asked, setAsked] = useState<{ question: string; answer: Answer | null; lang: string } | null>(null)

  const ask = (question: string) => {
    const q = question.trim()
    if (!q || !query.data || !scoped || !exposure || !report) return
    const l = detectLanguage(q, lang)
    const intent = detectIntent(q)
    setText('')
    // Only the addresses in this answer are used: the ones counted in the portfolio, or the one chosen. Addresses left out never enter.
    const inScope = scopeWallet ? [scopeWallet] : included
    const scope = {
      names: inScope.map((w) => w.label),
      left: [...included.filter((w) => !inScope.includes(w)).map((w) => w.label)],
      parts: included.flatMap((w) => (query.data ? [{ label: w.label, view: forWallet(query.data, w.id) }] : [])).filter((x) => inScope.some((w) => w.label === x.label)),
      question: q,
    }
    setAsked({ question: q, lang: l, answer: intent ? answerFor(intent, scoped, exposure, report, (x, v) => trIn(l, x, v), l, scope) : null })
  }
  const l = (asked?.lang ?? lang) as typeof lang
  return (
    <Card title={t('Ask about your portfolio')} description={t('Answers come from the reading of the addresses you follow, with fixed rules. They show what they rest on and what they cannot tell. This only reads: it cannot move funds, sign anything or change a delegation.')}>
      {wallets.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('Follow at least one address to ask about a portfolio.')} <Link to="/wallets" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Add an address')}</Link></p>
      ) : included.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('Every address is left out of the portfolio. Count at least one to see the total.')}</p>
      ) : query.busy.length > 0 && !query.data ? (
        <p role="status" className="text-sm" style={{ color: 'var(--muted)' }}>{t('Reading the addresses on their networks...')}</p>
      ) : !query.data ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('The portfolio could not be put together right now. Nothing here says the addresses are empty.')}</p>
      ) : (
        <div className="space-y-3">
          <label className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--ink-2)' }}>
            {t('Ask about')}
            <select aria-label={t('Ask about')} value={scopeWallet?.id ?? 'all'} onChange={(e) => setScopeId(e.target.value)} className="min-h-11 rounded-xl border px-3 text-sm" style={{ background: 'var(--inner-bg)', borderColor: 'var(--border)', color: 'var(--ink)' }}>
              <option value="all">{t('All the addresses counted in the portfolio')}</option>
              {included.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
            </select>
          </label>
          <ul className="flex flex-wrap gap-2">
            {SUGGESTED.map((s) => <li key={s.intent}><button type="button" onClick={() => ask(t(s.question))} className="glass-inner min-h-11 rounded-full px-4 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t(s.question)}</button></li>)}
          </ul>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(text) }}>
            <input aria-label={t('Ask about your portfolio')} value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder={t('Ask about your portfolio')} className="min-h-11 min-w-0 flex-1 rounded-xl border px-3 text-sm" style={{ background: 'var(--inner-bg)', borderColor: 'var(--border)', color: 'var(--ink)' }} />
            <button type="submit" disabled={text.trim() === ''} className="btn-primary min-h-11 rounded-full px-5 text-sm font-semibold disabled:opacity-50">{t('Ask')}</button>
          </form>
          {asked && (
            <div role="status" aria-live="polite" className="glass-inner space-y-2 rounded-2xl p-4 text-sm" lang={asked.lang}>
              <p className="font-semibold" style={{ color: 'var(--ink)' }}>{asked.question}</p>
              {asked.answer ? (
                <>
                  <ul className="space-y-1" style={{ color: 'var(--ink-2)' }}>{asked.answer.lines.map((x) => <li key={x}>{x}</li>)}</ul>
                  <div><p className="text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{trIn(l, BASED)}</p><ul className="list-disc pl-5 text-xs" style={{ color: 'var(--muted)' }}>{asked.answer.basis.map((x) => <li key={x}>{x}</li>)}</ul></div>
                  <div><p className="text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{trIn(l, CANNOT)}</p><ul className="list-disc pl-5 text-xs" style={{ color: 'var(--muted)' }}>{asked.answer.limits.map((x) => <li key={x}>{x}</li>)}</ul></div>
                </>
              ) : (
                <p style={{ color: 'var(--ink-2)' }}>{trIn(l, UNKNOWN)}</p>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
