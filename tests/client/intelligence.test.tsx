import { describe, expect, test } from 'bun:test'
import { renderToString } from 'react-dom/server'
import type { ReactNode } from 'react'
import { ApiError } from '../../src/services/api'
import { detectLanguage } from '../../src/features/assistant/language'
import { Conversation } from '../../src/features/assistant/conversation'
import { AnswerView } from '../../src/features/assistant/AnswerView'
import { AlertsView } from '../../src/features/alerts'
import { DiscoverView } from '../../src/features/discover'
import { ProjectsView } from '../../src/features/projects'
import { findingSummary, findingTitle, recordIdOf } from '../../src/features/intelligence/describe'
import { buildInsights } from '../../src/features/intelligence/insights'
import { InsightLine } from '../../src/features/intelligence/InsightLine'
import { SERVER_TEXTS } from '../../src/features/intelligence/serverTexts'
import { IntelligenceSummary, highlights } from '../../src/features/intelligence/Summary'
import { CoverageNote, FindingCard } from '../../src/features/intelligence/ui'
import { deriveIntelligenceState } from '../../src/features/intelligence/useIntelligence'
import { I18nProvider, trIn } from '../../src/lib/i18n'
import { translations } from '../../src/lib/translations'
import { buildMeta, buildOverview } from '../../src/shared/intelligence/product'
import type { ApiMeta, OverviewData } from '../../src/shared/intelligence/product/types'
import { toAiReadyInput } from '../../src/shared/intelligence/knowledge/ai'
import { deterministicAnswer, normalizeRequest } from '../../src/shared/intelligence/reasoning/deterministic'
import type { ReasoningResult } from '../../src/shared/intelligence/reasoning/types'
import { knowledgeOf } from '../fixtures/api'
import { NOW, call } from '../fixtures/interp'

const render = (node: ReactNode) => renderToString(<I18nProvider>{node}</I18nProvider>)
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ')
const OPTIONS = { explorerUrl: 'https://sepolia.basescan.org', now: NOW() }
const spread = (n: number, step: number) => Array.from({ length: n }, (_, i) => call(i * step, { method: 'claim' }))
const history = () => [...spread(34, 180), ...Array.from({ length: 6 }, (_, i) => call(34 * 180 + i, { method: 'claim', status: 'failed' })), ...Array.from({ length: 14 }, (_, i) => call(50 * 180 + i, { method: 'claim' }))]

async function fixture(records = history()): Promise<{ data: OverviewData; meta: ApiMeta }> {
  const k = await knowledgeOf(records)
  return { data: buildOverview(k, OPTIONS), meta: buildMeta(k, 'computed', OPTIONS) }
}

describe('what the screens show is decided in one place', () => {
  const data = { data: {} as OverviewData, meta: {} as ApiMeta }
  const q = (over: Partial<Parameters<typeof deriveIntelligenceState>[0]['query']>) => ({ isError: false, isFetching: false, data: undefined, error: null, ...over })
  test('no wallet, wrong network, loading, error and ready', () => {
    expect(deriveIntelligenceState({ network: 'none', query: q({}) })).toEqual({ kind: 'disconnected' })
    expect(deriveIntelligenceState({ network: 'unsupported', chainId: 1, query: q({}) })).toEqual({ kind: 'unsupported-network', chainId: 1 })
    expect(deriveIntelligenceState({ network: 'supported', query: q({}) })).toEqual({ kind: 'loading' })
    expect(deriveIntelligenceState({ network: 'supported', query: q({ isError: true, error: new ApiError('x', 502, 'sources_unavailable') }) })).toEqual({ kind: 'error', code: 'sources_unavailable' })
    expect(deriveIntelligenceState({ network: 'supported', query: q({ isError: true, error: new Error('boom') }) })).toEqual({ kind: 'error', code: 'unknown' })
  })
  test('a failed update keeps showing the last analysis, marked stale; a running update is "refreshing"', () => {
    const stale = deriveIntelligenceState({ network: 'supported', query: q({ data, isError: true }) })
    expect(stale).toMatchObject({ kind: 'ready', stale: true, refreshing: false })
    expect(deriveIntelligenceState({ network: 'supported', query: q({ data, isFetching: true }) })).toMatchObject({ kind: 'ready', stale: false, refreshing: true })
  })
})

describe('language of a question', () => {
  test('English, Portuguese and Spanish are told apart; unclear text keeps the interface language', () => {
    expect(detectLanguage('Which contracts does this wallet use the most?', 'pt')).toBe('en')
    expect(detectLanguage('Quais contratos esta carteira mais usa? Não sei', 'en')).toBe('pt')
    expect(detectLanguage('¿Qué contratos usa más esta billetera?', 'en')).toBe('es')
    expect(detectLanguage('0x1234', 'es')).toBe('es')
    expect(detectLanguage('', 'pt')).toBe('pt')
  })
})

describe('[fixture] words follow the codes of the findings', () => {
  test('every finding of a rich history gets a title and a sentence of its own, in every language, never an empty one', async () => {
    const { data } = await fixture()
    const types = new Set(data.findings.map((f) => f.type))
    expect(types.size).toBeGreaterThanOrEqual(4)
    for (const f of data.findings) {
      for (const lang of ['en', 'pt', 'es'] as const) {
        const t = (x: string, v?: Record<string, string | number>) => trIn(lang, x, v)
        expect(findingTitle(f.type, t).length).toBeGreaterThan(3)
        const s = findingSummary(f, t)
        expect(s.length).toBeGreaterThan(10)
        expect(s).not.toMatch(/\{\w+\}/) // no placeholder left unfilled
      }
    }
  })
  test('Portuguese and Spanish really differ from English for the sentences', async () => {
    const { data } = await fixture()
    const f = data.findings.find((x) => x.type === 'repeated-contract-interaction')
    if (!f) throw new Error('setup')
    const en = findingSummary(f, (x, v) => trIn('en', x, v))
    expect(findingSummary(f, (x, v) => trIn('pt', x, v))).not.toBe(en)
    expect(findingSummary(f, (x, v) => trIn('es', x, v))).not.toBe(en)
  })
  test('every fixed sentence of the engines is listed for translation and translated', async () => {
    const { data } = await fixture([...history(), call(70 * 180, { method: 'approve' })])
    const k = await knowledgeOf(history())
    const strings = new Set<string>()
    for (const f of data.findings) for (const s of [...f.limitations, ...f.missing]) strings.add(s)
    for (const r of Object.values(k.findings)) for (const s of [...r.finding.limitations, ...r.finding.missing]) strings.add(s)
    const input = toAiReadyInput(k, NOW())
    for (const req of [{ kind: 'overview' as const }, { kind: 'question' as const, question: 'What is missing?' }, { kind: 'question' as const, question: 'anomalies?' }]) {
      const out = deterministicAnswer(input, normalizeRequest(req, input))
      for (const c of out.answer.conclusions) for (const s of [c.statement, ...c.limitations, ...c.missing]) strings.add(s)
      for (const n of out.answer.dataNotes) strings.add(n)
    }
    const fixed = [...strings].filter((s) => !/\d|"|\(/.test(s) && !/^Possible, not confirmed/.test(s) && s.length > 15)
    expect(fixed.length).toBeGreaterThan(8)
    const missing = fixed.filter((s) => !SERVER_TEXTS.includes(s) && !(s in translations.pt))
    expect(missing).toEqual([])
    for (const s of SERVER_TEXTS) {
      expect(translations.pt[s]).toBeDefined()
      expect(translations.es[s]).toBeDefined()
    }
  })
})

describe('[fixture] findings look the same wherever they are shown', () => {
  test('a card names the kind of statement, the level, the number of records and a link to the evidence', async () => {
    const { data } = await fixture()
    const f = data.findings.find((x) => x.type === 'approval-then-operation' || x.type === 'repeated-contract-interaction')
    if (!f) throw new Error('setup')
    const html = render(<ul><FindingCard finding={f} /></ul>)
    const t = text(html)
    expect(t).toMatch(/Interpretation|Hypothesis/)
    expect(t).toContain('Confidence:')
    expect(t).toContain(`${f.records.length} records`)
    expect(html).toContain(`/wallets?finding=${encodeURIComponent(f.id)}#insights`)
  })
  test('the same card in Portuguese says the same things in Portuguese', async () => {
    const { data } = await fixture()
    const f = data.findings.find((x) => x.type === 'repeated-contract-interaction')
    if (!f) throw new Error('setup')
    const t = text(render(<ul><FindingCard finding={f} tr={(x, v) => trIn('pt', x, v)} /></ul>))
    expect(t).toContain('Interpretação')
    expect(t).toContain('Confiança: Média')
    expect(t).toContain('Ver as evidências')
  })
  test('coverage: how many records, never more than 100, "not live", and the warning when it is old or partial', async () => {
    const { meta } = await fixture()
    const ok = text(render(<CoverageNote meta={meta} />))
    expect(ok).toContain('at most 100')
    expect(ok).toContain('not live')
    expect(ok).toContain('Older activity may exist')
    const old = text(render(<CoverageNote meta={{ ...meta, freshness: 'stale', partial: [{ section: 'activity', code: 'refresh-failed' }] }} />))
    expect(old).toContain('may be out of date')
    expect(old).toContain('could not be updated; what is shown is older')
  })
})

describe('[fixture] the modules', () => {
  test('Alerts: what was observed, why it matters, limits, no accusation; an empty list says why', async () => {
    const view = await fixture()
    const t = text(render(<AlertsView {...view} refreshing={false} onRefresh={() => undefined} />))
    expect(t).toContain('What was observed')
    expect(t).toContain('Why it matters')
    expect(t).toContain('First analysis')
    expect(t).toContain('does not mean fraud')
    expect(t.toLowerCase()).not.toMatch(/\b(scam|hack(ed)?|attacker|malicious activity detected)\b/)
    const small = await fixture(spread(4, 600))
    const empty = text(render(<AlertsView {...small} refreshing={false} onRefresh={() => undefined} />))
    expect(empty).toContain('not enough loaded history')
    expect(empty).not.toContain('What was observed')
  })
  test('Alerts: a resolved alert is kept, labelled, and says its details are not kept', async () => {
    const view = await fixture()
    const alert = view.data.alerts[0]
    const data = { ...view.data, alerts: [alert, { ...alert, id: 'alert:gone', state: 'resolved' as const, resolvedAtRevision: 3, records: [], limitations: [] }] }
    const t = text(render(<AlertsView data={data} meta={view.meta} refreshing={false} onRefresh={() => undefined} />))
    expect(t).toContain('No longer found')
    expect(t).toContain('analysis 3')
    expect(t).toContain('lost when it restarts')
  })
  test('Discover: ordered by recency and says so, one card per discovery, no ranking words', async () => {
    const view = await fixture()
    const t = text(render(<DiscoverView {...view} refreshing={false} onRefresh={() => undefined} />))
    expect(t).toContain('The order is not a measure of how certain')
    expect(t).toContain('Confidence:')
    expect(t.toLowerCase()).not.toMatch(/\b(top|best|recommended|trending)\b/)
    const none = text(render(<DiscoverView {...(await fixture(spread(4, 600)))} refreshing={false} onRefresh={() => undefined} />))
    expect(none).toContain('not enough loaded history')
  })
  test('Projects: contracts are unknown and shown by address; evolution is withheld with the reason; links need proof', async () => {
    const view = await fixture(spread(8, 60))
    const t = text(render(<ProjectsView {...view} refreshing={false} onRefresh={() => undefined} />))
    expect(t).toContain('does not identify projects or protocols')
    expect(t).toContain('Unknown contract')
    expect(t).toContain('calls cover fewer than three days')
    const html = render(<ProjectsView {...view} refreshing={false} onRefresh={() => undefined} />)
    expect(html).toContain('/wallets?q=0x')
    expect(html).not.toMatch(/uniswap|aave|protocol name/i)
  })
  test('Dashboard summary: findings and counts only when there are some; loading, error and empty are said plainly', async () => {
    const view = await fixture()
    const ready = { kind: 'ready' as const, ...view, refreshing: false, stale: false }
    const t = text(render(<IntelligenceSummary state={ready} onRetry={() => undefined} onRefresh={() => undefined} refreshing={false} />))
    expect(t).toContain('What stands out')
    expect(t).toContain('Based on')
    expect(highlights(view.data).length).toBeLessThanOrEqual(3)
    expect(text(render(<IntelligenceSummary state={{ kind: 'loading' }} onRetry={() => undefined} onRefresh={() => undefined} refreshing={false} />))).toContain('Reading the activity')
    const err = text(render(<IntelligenceSummary state={{ kind: 'error', code: 'sources_unavailable' }} onRetry={() => undefined} onRefresh={() => undefined} refreshing={false} />))
    expect(err).toContain('could not be read')
    expect(err).toContain('not affected')
    const small = await fixture(spread(4, 600))
    const empty = text(render(<IntelligenceSummary state={{ kind: 'ready', ...small, refreshing: false, stale: false }} onRetry={() => undefined} onRefresh={() => undefined} refreshing={false} />))
    expect(empty).toContain('not enough loaded history')
    expect(empty).not.toContain(' alerts')
  })
})

describe('[fixture] activity rows carry the reading without changing the row', () => {
  test('a record with a reading shows its kind and a way to ask why; one without shows nothing', async () => {
    const view = await fixture()
    const readingEntry = Object.entries(view.data.readings)[0]
    const hash = readingEntry[0].split(':')[3]
    const item = { hash, logIndex: null } as Parameters<typeof recordIdOf>[0] & { hash: string }
    const insights = buildInsights(view.data, view.meta, () => undefined)
    const html = render(<InsightLine item={item as never} insights={insights} />)
    expect(text(html)).toContain('Why?')
    expect(render(<InsightLine item={{ hash: '0xabc', logIndex: null } as never} insights={insights} />)).toBe('')
  })
  test('the id of a row is the id of its record on this network', () => {
    expect(recordIdOf({ hash: '0xaa', logIndex: null }, 'eip155:84532')).toBe('tx:eip155:84532:0xaa')
    expect(recordIdOf({ hash: '0xaa', logIndex: 3 }, 'eip155:84532')).toBe('event:eip155:84532:0xaa:3')
  })
  test('sessions are found through any of their records, once each', async () => {
    const view = await fixture()
    const session = view.data.findings.find((f) => f.session)
    if (!session?.session) return
    const insights = buildInsights(view.data, view.meta, () => undefined)
    const ids = [...session.session.members, ...session.session.members]
    expect(insights.sessionsOf(ids).filter((s) => s.id === session.id)).toHaveLength(1)
    expect(insights.sessionsOf(['tx:eip155:84532:0xnothing'])).toEqual([])
  })
})

describe('the assistant answers in the language of the question and shows its basis', () => {
  async function result(question: string): Promise<{ r: ReasoningResult; view: Awaited<ReturnType<typeof fixture>> }> {
    const k = await knowledgeOf(history())
    const input = toAiReadyInput(k, NOW())
    const out = deterministicAnswer(input, normalizeRequest({ kind: 'question', question }, input))
    return { r: { answer: out.answer, meta: { generative: { status: 'not-needed', detail: '' }, cached: false, provider: null, usage: null, flags: [], rejected: [], generatedAt: new Date(NOW()).toISOString() } } as unknown as ReasoningResult, view: { data: buildOverview(k, OPTIONS), meta: buildMeta(k, 'stored', OPTIONS) } }
  }
  test('the same answer reads in English and in Portuguese, with evidence links, confidence and limits', async () => {
    const { r, view } = await result('Which contracts are used the most?')
    const findings = new Map(view.data.findings.map((f) => [f.id, f]))
    const en = text(render(<AnswerView result={r} findings={findings} lang="en" tr={(x, v) => trIn('en', x, v)} onExplain={() => undefined} />))
    const pt = text(render(<AnswerView result={r} findings={findings} lang="pt" tr={(x, v) => trIn('pt', x, v)} onExplain={() => undefined} />))
    expect(en).toContain('Answered by fixed rules')
    expect(en).toContain('The wallet called the same contract')
    expect(pt).toContain('Respondida por regras fixas')
    expect(pt).toContain('A carteira chamou o mesmo contrato')
    expect(pt).toContain('Ver as evidências')
    expect(pt).toContain('Limites e o que falta')
  })
  test('with no model the answer says generation is unavailable, in the language of the question', async () => {
    const { r, view } = await result('Which contracts are used the most?')
    const unavailable = { ...r, meta: { ...r.meta, generative: { status: 'unavailable', detail: '' } } } as ReasoningResult
    const findings = new Map(view.data.findings.map((f) => [f.id, f]))
    const es = text(render(<AnswerView result={unavailable} findings={findings} lang="es" tr={(x, v) => trIn('es', x, v)} onExplain={() => undefined} />))
    expect(es).toContain('La generación con IA no está disponible aquí')
  })
  test('insufficiency is said, not hidden', async () => {
    const k = await knowledgeOf(spread(4, 600))
    const input = toAiReadyInput(k, NOW())
    const out = deterministicAnswer(input, normalizeRequest({ kind: 'question', question: 'Any anomalies?' }, input))
    const r = { answer: out.answer, meta: { generative: { status: 'not-needed', detail: '' }, cached: false, flags: [], rejected: [], generatedAt: new Date(NOW()).toISOString() } } as unknown as ReasoningResult
    const t = text(render(<AnswerView result={r} findings={new Map()} lang="en" tr={(x, v) => trIn('en', x, v)} onExplain={() => undefined} />))
    expect(t).toContain('The records do not allow a conclusion yet')
    expect(t).toContain('Not enough evidence')
  })
})

describe('the conversation belongs to one wallet and keeps no history', () => {
  const last = (c: Conversation) => c.getSnapshot().messages[c.getSnapshot().messages.length - 1]
  const answer = (refs: string[] = ['finding:a:1']): ReasoningResult => ({ answer: { conclusions: [{ references: refs }] }, meta: {} }) as unknown as ReasoningResult
  const deferred = () => {
    let resolve!: (r: ReasoningResult) => void
    let reject!: (e: unknown) => void
    const promise = new Promise<ReasoningResult>((a, b) => ((resolve = a), (reject = b)))
    return { promise, resolve, reject }
  }

  test('a question and its answer; the finding being discussed becomes the focus of the next question', async () => {
    const seen: Array<{ owner: string; findingId?: string }> = []
    const c = new Conversation((owner, args) => (seen.push({ owner, findingId: args.findingId }), Promise.resolve(answer())))
    c.setOwner('0xaaa')
    await c.send('first', 'en')
    await c.send('why?', 'en')
    expect(seen).toEqual([{ owner: '0xaaa', findingId: undefined }, { owner: '0xaaa', findingId: 'finding:a:1' }])
    expect(c.getSnapshot().messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
  })

  test('an answer that arrives after switching wallet is dropped, and the new wallet starts empty', async () => {
    const d = deferred()
    const c = new Conversation(() => d.promise)
    c.setOwner('0xaaa')
    const sending = c.send('question for A', 'en')
    expect(c.getSnapshot().pending).toBe(true)
    c.setOwner('0xbbb')
    d.resolve(answer())
    await sending
    expect(c.getSnapshot()).toMatchObject({ messages: [], focus: null, clearedByWallet: true, pending: false })
  })

  test('"new conversation" inherits nothing: no messages, no focus, and a late answer is dropped', async () => {
    const d = deferred()
    const c = new Conversation(() => d.promise)
    c.setOwner('0xaaa')
    const sending = c.send('q', 'en')
    c.clear()
    d.resolve(answer())
    await sending
    expect(c.getSnapshot()).toMatchObject({ messages: [], focus: null, clearedByWallet: false })
  })

  test('only one question runs at a time; failures are shown as failures and can be asked again', async () => {
    const d = deferred()
    let calls = 0
    const c = new Conversation(() => ((calls += 1), calls === 1 ? d.promise : Promise.resolve(answer())))
    c.setOwner('0xaaa')
    const first = c.send('one', 'en')
    await c.send('two', 'en') // ignored: one is running
    expect(calls).toBe(1)
    d.reject(new ApiError('x', 502, 'knowledge_unavailable'))
    await first
    const failed = last(c)
    expect(failed).toMatchObject({ role: 'assistant', status: 'error', error: 'knowledge_unavailable' })
    await c.send('one', 'en')
    expect(last(c)).toMatchObject({ status: 'done' })
  })

  test('a focus that no longer exists is dropped and the question is asked again without it', async () => {
    const seen: Array<string | undefined> = []
    const c = new Conversation((_o, args) => {
      seen.push(args.findingId)
      return args.findingId ? Promise.reject(new ApiError('x', 404, 'not_found')) : Promise.resolve(answer([]))
    })
    c.setOwner('0xaaa')
    await c.send('first', 'en', { findingId: 'finding:old:1' })
    expect(seen).toEqual(['finding:old:1', undefined])
    expect(last(c)).toMatchObject({ status: 'done' })
  })

  test('nothing is asked without a wallet', async () => {
    let calls = 0
    const c = new Conversation(() => ((calls += 1), Promise.resolve(answer())))
    await c.send('q', 'en')
    expect(calls).toBe(0)
  })
})
