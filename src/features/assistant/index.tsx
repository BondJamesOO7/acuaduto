import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, RotateCcw, Send } from 'lucide-react'
import { IntelligenceGate } from '@/features/intelligence/ui'
import { useIntelligence } from '@/features/intelligence/useIntelligence'
import { apiErrorText } from '@/features/intelligence/ui'
import { Notice } from '@/features/wallets/parts'
import { T, trIn, useI18n } from '@/lib/i18n'
import { fetchIntelligenceStatus } from '@/services/intelligence'
import type { FindingView } from '@/shared/intelligence/product/types'
import { Card } from '@/ui/Card'
import { AnswerView } from './AnswerView'
import { detectLanguage } from './language'
import { useAssistant } from './useAssistant'

const MAX = 500
/** Suggestions of what to ask. They are questions the user can send, not answers: each one goes through the same path as typed text. */
const SUGGESTIONS = [T('What happened recently?'), T('Which contracts does this wallet use the most?'), T('Are there any sessions?'), T('Has the behavior changed?'), T('What information is missing?')]

const GENERATIVE_REASON: Record<string, string> = {
  available: T('AI generation is available for this deployment.'),
  'not-configured': T('AI generation is not configured. Answers come from fixed rules applied to the findings.'),
  disabled: T('AI generation is turned off. Answers come from fixed rules applied to the findings.'),
  unauthorized: T('AI generation is not available to this page. Answers come from fixed rules applied to the findings.'),
}

/**
 * Questions about the connected wallet, in plain language. Fixed rules answer what they can; an AI model is used only if the
 * server allows it for the request (it does not for a public visitor). Every answer shows its evidence, its confidence and its limits.
 */
export function Assistant() {
  const { t, lang } = useI18n()
  const intel = useIntelligence()
  const status = useQuery({ queryKey: ['intelligence-status'], queryFn: fetchIntelligenceStatus, staleTime: 300_000, retry: false })
  const chat = useAssistant(intel.address)
  const [text, setText] = useState('')
  const findings = useMemo(() => (intel.state.kind === 'ready' ? new Map<string, FindingView>(intel.state.data.findings.map((f) => [f.id, f])) : new Map<string, FindingView>()), [intel.state])

  const submit = (question: string) => {
    const clean = question.trim()
    if (!clean || chat.pending) return
    setText('')
    void chat.send(clean, detectLanguage(clean, lang))
  }
  const generative = status.data?.data.reasoning.generative

  return (
    <section aria-labelledby="assistant-title" className="space-y-4">
      <h1 id="assistant-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Assistant')}</h1>
      <IntelligenceGate state={intel.state} onRetry={() => void intel.refresh()}>
        {() => (
          <>
            <Notice>
              {t('Ask about the wallet you connected. Answers rest on the analysed activity (at most the 100 most recent records) and say what they are based on. The assistant only reads: it never signs or sends anything.')}{' '}
              {generative ? t(GENERATIVE_REASON[generative.reason]) : status.isError ? t('The state of AI generation could not be read. Answers come from fixed rules.') : ''}
            </Notice>
            <Card title={t('Ask a question')}>
              <div className="space-y-4">
                {chat.clearedByWallet && <Notice>{t('The conversation was cleared because you switched wallet.')}</Notice>}
                <div role="log" aria-live="polite" aria-label={t('Conversation')} className="space-y-3">
                  {chat.messages.map((m) =>
                    m.role === 'user' ? (
                      <p key={m.id} className="ml-auto max-w-[85%] rounded-2xl px-4 py-2.5 text-sm" style={{ background: 'var(--accent)', color: 'var(--on-accent, #fff)' }}>{m.text}</p>
                    ) : (
                      <div key={m.id} className="max-w-full">
                        {m.status === 'pending' && (
                          <p className="flex items-center gap-2 text-sm" style={{ color: 'var(--muted)' }} role="status">
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('Reading the findings...')}
                          </p>
                        )}
                        {m.status === 'error' && (
                          <div role="alert" className="space-y-2 text-sm" style={{ color: 'var(--ink-2)' }}>
                            <p>{t('The question could not be answered: {reason}', { reason: t(apiErrorText(m.error ?? 'unknown')) })}</p>
                            <button type="button" onClick={() => submit(m.question)} disabled={chat.pending} className="glass-inner min-h-10 rounded-full px-4 text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>{t('Ask again')}</button>
                          </div>
                        )}
                        {m.status === 'done' && m.result && (
                          <AnswerView result={m.result} findings={findings} lang={m.lang} tr={(x, v) => trIn(m.lang, x, v)} onExplain={(id) => void chat.send(trIn(m.lang, 'Explain this'), m.lang, { kind: 'explain', findingId: id })} />
                        )}
                      </div>
                    ),
                  )}
                </div>
                {chat.messages.length === 0 && (
                  <div className="space-y-2">
                    <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('You can ask, for example:')}</p>
                    <ul className="flex flex-wrap gap-2">
                      {SUGGESTIONS.map((s) => (
                        <li key={s}>
                          <button type="button" onClick={() => submit(t(s))} disabled={chat.pending} className="glass-inner min-h-10 rounded-full px-4 text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>{t(s)}</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    submit(text)
                  }}
                  className="space-y-2"
                >
                  <label className="block">
                    <span className="sr-only">{t('Your question')}</span>
                    <textarea
                      value={text}
                      onChange={(e) => setText(e.target.value.slice(0, MAX))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          submit(text)
                        }
                      }}
                      rows={2}
                      maxLength={MAX}
                      placeholder={t('Ask about this wallet...')}
                      className="glass-inner w-full resize-none rounded-2xl px-4 py-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                      style={{ color: 'var(--ink)' }}
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>{t('{n} of {max} characters', { n: text.length, max: MAX })}</p>
                    <div className="flex items-center gap-2">
                      {chat.messages.length > 0 && (
                        <button type="button" onClick={chat.clear} className="glass-inner inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold" style={{ color: 'var(--ink)' }}>
                          <RotateCcw className="size-4" aria-hidden="true" /> {t('New conversation')}
                        </button>
                      )}
                      <button type="submit" disabled={chat.pending || text.trim().length === 0} className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-40">
                        <Send className="size-4" aria-hidden="true" /> {t('Ask')}
                      </button>
                    </div>
                  </div>
                </form>
                <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('The conversation is not saved. It disappears when you reload or leave this page. Follow-up questions refer to the finding being discussed.')}</p>
              </div>
            </Card>
          </>
        )}
      </IntelligenceGate>
    </section>
  )
}
