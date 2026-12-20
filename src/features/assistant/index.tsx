import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Loader2, MessageSquarePlus, Send } from 'lucide-react'
import { IntelligenceGate } from '@/features/intelligence/ui'
import { useIntelligence } from '@/features/intelligence/useIntelligence'
import { useSelection } from '@/features/network/selection'
import { apiErrorText } from '@/features/intelligence/ui'
import { Notice } from '@/features/wallets/parts'
import { T, trIn, useI18n } from '@/lib/i18n'
import { fetchIntelligenceStatus } from '@/services/intelligence'
import type { FindingView } from '@/shared/intelligence/product/types'
import { AskPortfolio } from '@/features/portfolio/AskPortfolio'
import { Card } from '@/ui/Card'
import { AnswerView } from './AnswerView'
import { detectLanguage } from './language'
import { ownerOf, useAssistant } from './useAssistant'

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
  const selection = useSelection()
  const status = useQuery({ queryKey: ['intelligence-status'], queryFn: fetchIntelligenceStatus, staleTime: 300_000, retry: false })
  const chat = useAssistant(intel.address ? ownerOf('base-sepolia', intel.address) : '')
  const [text, setText] = useState('')
  const findings = useMemo(() => (intel.state.kind === 'ready' ? new Map<string, FindingView>(intel.state.data.findings.map((f) => [f.id, f])) : new Map<string, FindingView>()), [intel.state])
  const messages = chat.active?.messages ?? []
  const pending = chat.active?.pending ?? false
  const inChat = chat.view === 'chat'

  const submit = (question: string) => {
    const clean = question.trim()
    if (!clean || pending) return
    setText('')
    void chat.send(clean, detectLanguage(clean, lang))
  }
  const generative = status.data?.data.reasoning.generative
  const BUTTON = 'glass-inner inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

  return (
    <section aria-labelledby="assistant-title" className="space-y-4">
      <h1 id="assistant-title" className="display text-2xl font-semibold" style={{ color: 'var(--ink)' }}>{t('Assistant')}</h1>
      <AskPortfolio />
      <IntelligenceGate state={intel.state} onRetry={() => void intel.refresh()}>
        {() => (
          <>
            <Notice>
              {selection.source === 'lookup' ? t('Ask about the address you are looking up. Answers rest on the analysed activity (at most the 100 most recent records) and say what they are based on. The assistant only reads: it never signs or sends anything.') : t('Ask about the wallet you connected. Answers rest on the analysed activity (at most the 100 most recent records) and say what they are based on. The assistant only reads: it never signs or sends anything.')}{' '}
              {generative ? t(GENERATIVE_REASON[generative.reason]) : status.isError ? t('The state of AI generation could not be read. Answers come from fixed rules.') : ''}
            </Notice>
            <Card title={inChat ? t('Conversation') : t('Ask a question')}>
              <div className="space-y-4">
                {chat.clearedByOwner && <Notice>{t('The conversations were cleared because you switched wallet or network.')}</Notice>}

                <div className="flex flex-wrap items-center gap-2">
                  {inChat && (
                    <button type="button" onClick={chat.showSuggestions} className={BUTTON} style={{ color: 'var(--ink)' }}>
                      <ArrowLeft className="size-4" aria-hidden="true" /> {t('Back to suggestions')}
                    </button>
                  )}
                  <button type="button" onClick={chat.newConversation} disabled={inChat && messages.length === 0} className={`${BUTTON} disabled:opacity-40`} style={{ color: 'var(--ink)' }}>
                    <MessageSquarePlus className="size-4" aria-hidden="true" /> {t('New conversation')}
                  </button>
                </div>

                {inChat && (
                  <div role="log" aria-live="polite" aria-label={t('Conversation')} className="space-y-3">
                    {messages.length === 0 && <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('A new conversation. Ask something below, or go back to the suggestions.')}</p>}
                    {messages.map((m) =>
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
                              <button type="button" onClick={() => submit(m.question)} disabled={pending} className="glass-inner min-h-10 rounded-full px-4 text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>{t('Ask again')}</button>
                            </div>
                          )}
                          {m.status === 'done' && m.result && (
                            <AnswerView result={m.result} findings={findings} lang={m.lang} tr={(x, v) => trIn(m.lang, x, v)} onExplain={(id) => void chat.send(trIn(m.lang, 'Explain this'), m.lang, { kind: 'explain', findingId: id })} />
                          )}
                        </div>
                      ),
                    )}
                  </div>
                )}

                {!inChat && (
                  <div className="space-y-3">
                    <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('You can ask, for example:')}</p>
                    <ul className="flex flex-wrap gap-2">
                      {SUGGESTIONS.map((s) => (
                        <li key={s}>
                          <button type="button" onClick={() => submit(t(s))} disabled={pending} className={`${BUTTON} disabled:opacity-40`} style={{ color: 'var(--ink)' }}>{t(s)}</button>
                        </li>
                      ))}
                    </ul>
                    {chat.items.some((i) => i.messages > 0) && (
                      <div className="space-y-2">
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Conversations in this session')}</h3>
                        <ul className="space-y-2">
                          {chat.items.filter((i) => i.messages > 0).map((i) => (
                            <li key={i.id} className="glass-inner flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5">
                              <span className="min-w-0 text-sm" style={{ color: 'var(--ink)' }}>
                                <span className="block truncate font-semibold">{i.title}</span>
                                <span className="block text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>{t('{n} messages', { n: i.messages })}{i.pending ? ` · ${t('answering')}` : ''}{i.id === chat.activeId ? ` · ${t('Current')}` : ''}</span>
                              </span>
                              <button type="button" onClick={() => chat.resume(i.id)} className="min-h-10 shrink-0 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Resume')}</button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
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
                      placeholder={inChat ? t('Ask about this wallet...') : t('Or write your own question to start a new conversation...')}
                      className="glass-inner w-full resize-none rounded-2xl px-4 py-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                      style={{ color: 'var(--ink)' }}
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>{t('{n} of {max} characters', { n: text.length, max: MAX })}</p>
                    <button type="submit" disabled={pending || text.trim().length === 0} className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-40">
                      <Send className="size-4" aria-hidden="true" /> {t('Ask')}
                    </button>
                  </div>
                </form>
                <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Conversations are not saved. They stay available while you use this page and disappear when you reload it. Follow-up questions refer to the finding being discussed.')}</p>
              </div>
            </Card>
          </>
        )}
      </IntelligenceGate>
    </section>
  )
}
