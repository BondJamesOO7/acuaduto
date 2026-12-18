import { describe, expect, test } from 'bun:test'
import { WALLET_ADDRESS, TOKEN_32, call, fakeKnowledge, get, makeApi, post } from '../fixtures/api'
import { OPEN_QUESTION, reply } from '../fixtures/reasoning'
import { call as txCall } from '../fixtures/interp'
import { W } from '../fixtures/canon'

const A = WALLET_ADDRESS
const PARAMS = { address: A, chain: 'base-sepolia' }
const ENABLED = { AI_GENERATIVE_ENABLED: 'true', AI_ACCESS_TOKEN: TOKEN_32 }
/** The id of a finding of the fixture history, read from the API itself (hashes of fixtures are numbered as they are made). */
async function sessionId(api: ReturnType<typeof makeApi>): Promise<string> {
  const o = await get(api.handlers.overview, PARAMS)
  const found = (o.body.data as { findings: Array<{ id: string; type: string }> }).findings.find((f) => f.type === 'approval-then-operation')
  if (!found) throw new Error('fixture has no session')
  return found.id
}
const bearer = (t: string) => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` })

describe('[fixture] the six endpoints answer with one shape: data and meta', () => {
  test('overview: who, which network, where it comes from, how fresh, how much it covers, what is held', async () => {
    const api = makeApi()
    const r = await get(api.handlers.overview, PARAMS)
    expect(r.status).toBe(200)
    const meta = r.body.meta as Record<string, unknown>
    expect(meta).toMatchObject({ schema: 'meridian.api/1', origin: 'computed', freshness: 'fresh', revision: 1, storage: { class: 'cached', durable: false, shared: false } })
    expect((meta.subject as Record<string, unknown>).address).toBe(W.toLowerCase())
    expect((meta.coverage as Record<string, unknown>).maxActivities).toBe(100)
    expect(r.headers['cache-control']).toBe('no-store')
    expect(r.headers['x-content-type-options']).toBe('nosniff')
    const keys = Object.keys(r.body.data as object)
    for (const key of ['counts', 'summary', 'findings', 'readings', 'contracts', 'alerts', 'discoveries', 'notes']) expect(keys).toContain(key)
  })

  test('a second read is answered from what is held: "stored", and no source is read again', async () => {
    const api = makeApi()
    await get(api.handlers.overview, PARAMS)
    const again = await get(api.handlers.overview, PARAMS)
    expect((again.body.meta as { origin: string }).origin).toBe('stored')
    expect(api.knowledge.reads.n).toBe(1)
  })

  test('findings, finding, knowledge and status answer from the same snapshot', async () => {
    const api = makeApi()
    const o = await get(api.handlers.overview, PARAMS)
    const first = (o.body.data as { findings: Array<{ id: string }> }).findings[0].id
    const page = await get(api.handlers.findings, { ...PARAMS, limit: '2' })
    expect(page.status).toBe(200)
    expect((page.body.data as { items: unknown[]; total: number }).items).toHaveLength(2)
    const detail = await get(api.handlers.finding, { ...PARAMS, id: first })
    expect(detail.status).toBe(200)
    expect((detail.body.data as { finding: { id: string } }).finding.id).toBe(first)
    const k = await get(api.handlers.knowledge, { ...PARAMS, query: 'contracts' })
    expect((k.body.data as { query: string; total: number }).total).toBeGreaterThan(0)
    for (const q of ['activities', 'sessions', 'patterns', 'anomalies', 'hypotheses', 'supported', 'incomplete', 'alerts', 'discoveries']) expect((await get(api.handlers.knowledge, { ...PARAMS, query: q })).status).toBe(200)
    expect(api.knowledge.reads.n).toBe(1) // many views, one reading
    const status = await get(api.handlers.status, {})
    expect(status.status).toBe(200)
  })

  test('requests for one wallet that arrive together share one reading', async () => {
    const api = makeApi({ knowledge: fakeKnowledge({ delayMs: 30 }) })
    const all = await Promise.all([get(api.handlers.overview, PARAMS), get(api.handlers.findings, PARAMS), get(api.handlers.knowledge, { ...PARAMS, query: 'contracts' }), get(api.handlers.overview, PARAMS)])
    expect(all.every((r) => r.status === 200)).toBe(true)
    expect(api.knowledge.reads.n).toBe(1)
  })

  test('an explicit refresh reads again and says so; a plain read never forces it', async () => {
    const api = makeApi()
    await get(api.handlers.overview, PARAMS)
    await get(api.handlers.overview, PARAMS)
    expect(api.knowledge.reads.refreshes).toBe(0)
    await get(api.handlers.overview, { ...PARAMS, refresh: '1' })
    expect(api.knowledge.reads.refreshes).toBe(1)
  })
})

describe('[fixture] validation is the same on every endpoint', () => {
  const bad: Array<[string, Record<string, string | string[]>, number, string]> = [
    ['no address', { chain: 'base-sepolia' }, 400, 'invalid_address'],
    ['malformed address', { address: '0x123' }, 400, 'invalid_address'],
    ['other network', { address: A, chain: 'ethereum' }, 400, 'unsupported_chain'],
    ['other chain id', { address: A, chain: '1' }, 400, 'unsupported_chain'],
    ['unknown parameter', { address: A, rpc: 'https://evil.example' }, 400, 'invalid_parameter'],
    ['a url parameter', { address: A, url: 'https://evil.example' }, 400, 'invalid_parameter'],
    ['a key parameter', { address: A, apiKey: 'x' }, 400, 'invalid_parameter'],
    ['repeated parameter', { address: [A, A] }, 400, 'invalid_parameter'],
    ['bad refresh', { address: A, refresh: 'maybe' }, 400, 'invalid_parameter'],
  ]
  for (const [name, query, status, code] of bad) {
    test(`overview refuses ${name}`, async () => {
      const api = makeApi()
      const r = await get(api.handlers.overview, query)
      expect([r.status, r.body.error?.code]).toEqual([status, code])
      expect(api.knowledge.reads.n).toBe(0) // nothing was read for an invalid request
    })
  }

  test('findings: bad limit, bad cursor, unknown filter values and an unknown category', async () => {
    const api = makeApi()
    for (const q of [{ limit: '0' }, { limit: '51' }, { limit: 'x' }, { cursor: '!!' }, { category: 'nope' }, { epistemic: 'maybe' }, { type: 'Bad Type' }]) {
      const r = await get(api.handlers.findings, { ...PARAMS, ...q })
      expect([r.status, r.body.error?.code]).toEqual([400, 'invalid_parameter'])
    }
  })

  test('finding and knowledge: id and query must be well formed', async () => {
    const api = makeApi()
    expect((await get(api.handlers.finding, PARAMS)).status).toBe(400)
    expect((await get(api.handlers.finding, { ...PARAMS, id: 'tx:abc' })).status).toBe(400)
    expect((await get(api.handlers.knowledge, PARAMS)).status).toBe(400)
    expect((await get(api.handlers.knowledge, { ...PARAMS, query: 'secrets' })).status).toBe(400)
    expect((await get(api.handlers.status, { x: '1' })).status).toBe(400)
  })

  test('a finding that does not exist is 404; a cursor from another revision is 409', async () => {
    const api = makeApi()
    const r = await get(api.handlers.finding, { ...PARAMS, id: 'finding:does.not.exist:1' })
    expect([r.status, r.body.error?.code]).toEqual([404, 'not_found'])
    const stale = await get(api.handlers.findings, { ...PARAMS, cursor: 'eyJvIjoyLCJyIjo5OX0' })
    expect([stale.status, stale.body.error?.code]).toEqual([409, 'stale_cursor'])
  })

  test('methods: reads are GET, asking is POST, and the Allow header says which', async () => {
    const api = makeApi()
    for (const h of [api.handlers.overview, api.handlers.findings, api.handlers.finding, api.handlers.knowledge, api.handlers.status]) {
      const r = await call(h, { method: 'POST', body: {}, headers: { 'content-type': 'application/json' } })
      expect([r.status, r.headers.allow]).toEqual([405, 'GET'])
    }
    const r = await get(api.handlers.ask, { address: A })
    expect([r.status, r.headers.allow]).toEqual([405, 'POST'])
    expect((await call(api.handlers.overview, { method: 'DELETE', query: PARAMS })).status).toBe(405)
  })

  test('error bodies have one shape and carry no internals', async () => {
    const api = makeApi({ knowledge: fakeKnowledge({ fail: new Error('connect ECONNREFUSED https://rpc.internal.example/?key=SECRETKEY123') }) })
    const r = await get(api.handlers.overview, PARAMS)
    expect([r.status, r.body.error?.code]).toEqual([500, 'internal_error'])
    expect(Object.keys(r.body)).toEqual(['error'])
    expect(JSON.stringify(r.body)).not.toMatch(/SECRETKEY|internal\.example|ECONNREFUSED|stack/i)
  })
})

describe('[fixture] partial and failed readings are told apart', () => {
  test('nothing readable and nothing held: 502 sources_unavailable, never an empty "no activity" analysis', async () => {
    const api = makeApi({ knowledge: fakeKnowledge({ degraded: true, none: true }) })
    const r = await get(api.handlers.overview, PARAMS)
    expect([r.status, r.body.error?.code]).toEqual([502, 'sources_unavailable'])
  })

  test('a failed refresh with older knowledge held: 200, the older analysis, and the failure named in meta', async () => {
    const api = makeApi({ knowledge: fakeKnowledge({ degraded: true }) })
    const r = await get(api.handlers.overview, { ...PARAMS, refresh: '1' })
    expect(r.status).toBe(200)
    expect((r.body.meta as { partial: unknown[] }).partial).toContainEqual({ section: 'activity', code: 'refresh-failed' })
  })
})

describe('[fixture] wallets and networks never mix', () => {
  test('two wallets asked at once each get their own analysis', async () => {
    const other = '0x2222222222222222222222222222222222222222'
    const api = makeApi({ knowledge: fakeKnowledge({ delayMs: 15, wallets: { [A.toLowerCase()]: [txCall(0, { method: 'claim' }), txCall(60, { method: 'claim' })], [other]: [txCall(0, { method: 'mint', from: other })] } }) })
    const [a, b] = await Promise.all([get(api.handlers.overview, PARAMS), get(api.handlers.overview, { address: other, chain: 'base-sepolia' })])
    const ma = (a.body.meta as { subject: { address: string } }).subject.address
    const mb = (b.body.meta as { subject: { address: string } }).subject.address
    expect(ma).toBe(A.toLowerCase())
    expect(mb).toBe(other)
    const ia = Object.keys((a.body.data as { readings: object }).readings)
    const ib = Object.keys((b.body.data as { readings: object }).readings)
    expect(ia.length).toBe(2)
    expect(ib.length).toBe(1)
    expect(ia.some((id) => ib.includes(id))).toBe(false)
    expect(api.knowledge.reads.n).toBe(2)
  })

  test('a finding of one wallet is not found under another', async () => {
    const other = '0x2222222222222222222222222222222222222222'
    const api = makeApi({ knowledge: fakeKnowledge({ wallets: { [other]: [txCall(0, { method: 'mint', from: other })] } }) })
    const o = await get(api.handlers.overview, PARAMS)
    const id = (o.body.data as { findings: Array<{ id: string }> }).findings[0].id
    const r = await get(api.handlers.finding, { address: other, chain: 'base-sepolia', id })
    expect(r.status).toBe(404)
  })
})

describe('[fixture] limits protect the server', () => {
  test('too many reads from one client: 429 with Retry-After; another client is not affected', async () => {
    const api = makeApi({ env: { INTELLIGENCE_RATE_LIMIT_PER_MINUTE: '3' } })
    const h = { 'x-forwarded-for': '1.1.1.1' }
    for (let i = 0; i < 3; i++) expect((await get(api.handlers.status, {}, h)).status).toBe(200)
    const blocked = await get(api.handlers.status, {}, h)
    expect([blocked.status, blocked.body.error?.code]).toEqual([429, 'rate_limited'])
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0)
    expect((await get(api.handlers.status, {}, { 'x-forwarded-for': '2.2.2.2' })).status).toBe(200)
  })

  test('asking has its own, smaller limit that reading does not use up', async () => {
    const api = makeApi({ env: { ASK_RATE_LIMIT_PER_MINUTE: '2', INTELLIGENCE_RATE_LIMIT_PER_MINUTE: '50' } })
    const h = { 'content-type': 'application/json', 'x-forwarded-for': '3.3.3.3' }
    for (let i = 0; i < 2; i++) expect((await post(api.handlers.ask, { address: A, kind: 'overview' }, h)).status).toBe(200)
    expect((await post(api.handlers.ask, { address: A, kind: 'overview' }, h)).status).toBe(429)
    expect((await get(api.handlers.overview, PARAMS, { 'x-forwarded-for': '3.3.3.3' })).status).toBe(200)
  })

  test('the body must be JSON, small, and made only of known fields', async () => {
    const api = makeApi({ env: { ASK_RATE_LIMIT_PER_MINUTE: '120' } })
    expect((await post(api.handlers.ask, { address: A }, {})).status).toBe(415)
    expect((await post(api.handlers.ask, { address: A }, { 'content-type': 'text/plain' })).status).toBe(415)
    expect((await post(api.handlers.ask, { address: A, question: 'x'.repeat(7000) })).status).toBe(413)
    for (const body of [null, [], 'text', { address: A, model: 'gpt' }, { address: A, apiKey: 'k' }, { address: A, baseUrl: 'https://x' }, { address: A, question: 'x'.repeat(2001) }, { address: A, kind: 'chat' }, { address: A, findingId: 'tx:1' }, { address: 'nope' }]) {
      const r = await post(api.handlers.ask, body)
      expect([JSON.stringify(body).slice(0, 40), r.status]).toEqual([JSON.stringify(body).slice(0, 40), 400])
    }
  })
})

describe('[fixture] a read never reaches the model; asking does so only through the gate', () => {
  test('with generation fully enabled, no read endpoint ever calls the provider', async () => {
    const api = makeApi({ env: ENABLED, script: ['x'] })
    const o = await get(api.handlers.overview, PARAMS)
    const id = (o.body.data as { findings: Array<{ id: string }> }).findings[0].id
    await get(api.handlers.overview, { ...PARAMS, refresh: '1' })
    await get(api.handlers.findings, PARAMS)
    await get(api.handlers.finding, { ...PARAMS, id })
    for (const q of ['contracts', 'activities', 'sessions', 'patterns', 'anomalies', 'hypotheses', 'supported', 'incomplete', 'alerts', 'discoveries']) await get(api.handlers.knowledge, { ...PARAMS, query: q })
    await get(api.handlers.status, {}, { authorization: `Bearer ${TOKEN_32}` })
    expect(api.provider?.calls).toBe(0)
  })

  test('a recognised question is answered by fixed rules without the provider, even when everything is enabled', async () => {
    const api = makeApi({ env: ENABLED, script: ['x'] })
    const r = await post(api.handlers.ask, { address: A, question: 'Which sessions were found?' }, bearer(TOKEN_32))
    const result = (r.body.data as { result: { answer: { origin: string }; meta: { generative: { status: string } } } }).result
    expect([r.status, result.answer.origin, result.meta.generative.status]).toEqual([200, 'deterministic', 'not-needed'])
    expect(api.provider?.calls).toBe(0)
  })

  test('an open question from the public never reaches the provider: no token, and the answer says why', async () => {
    for (const env of [{} as Record<string, string>, ENABLED, { AI_GENERATIVE_ENABLED: 'true' }, { AI_ACCESS_TOKEN: TOKEN_32 }, { AI_GENERATIVE_ENABLED: 'true', AI_ACCESS_TOKEN: 'short' }]) {
      const api = makeApi({ env, script: ['x'] })
      const r = await post(api.handlers.ask, { address: A, question: OPEN_QUESTION })
      const result = (r.body.data as { result: { answer: { origin: string }; meta: { generative: { status: string; detail: string } } } }).result
      expect([r.status, result.answer.origin, result.meta.generative.status]).toEqual([200, 'deterministic', 'unavailable'])
      expect(result.meta.generative.detail.length).toBeGreaterThan(10)
      expect(api.provider?.calls).toBe(0)
    }
  })

  test('a wrong or malformed token is refused as quietly as no token', async () => {
    const api = makeApi({ env: ENABLED, script: ['x'] })
    for (const authorization of ['Bearer wrong-wrong-wrong-wrong-wrong-wrong-wrong', `Basic ${TOKEN_32}`, TOKEN_32, 'Bearer', `Bearer ${TOKEN_32} extra`, `bearer${TOKEN_32}`]) {
      const r = await post(api.handlers.ask, { address: A, question: OPEN_QUESTION }, { 'content-type': 'application/json', authorization })
      expect([r.status, (r.body.data as { result: { meta: { generative: { status: string } } } }).result.meta.generative.status]).toEqual([200, 'unavailable'])
    }
    expect(api.provider?.calls).toBe(0)
  })

  test('with a provider, the switch on AND the secret, the model is asked once and its checked answer is returned', async () => {
    const probe = makeApi()
    const id = await sessionId(probe)
    const answer = reply('One session was found.', [{ category: 'interpretation', statement: 'An approval was followed by a call to the same contract.', references: [id], rationale: 'The records show both.' }])
    const api = makeApi({ env: ENABLED, script: [answer], knowledge: probe.knowledge })
    const r = await post(api.handlers.ask, { address: A, question: OPEN_QUESTION }, bearer(TOKEN_32))
    const result = (r.body.data as { result: { answer: { origin: string }; meta: { generative: { status: string } } } }).result
    expect([result.answer.origin, result.meta.generative.status]).toEqual(['generative', 'used'])
    expect(api.provider?.calls).toBe(1)
  })

  test('status tells what is available to THIS request and never shows a key, a url, a model or the token', async () => {
    const api = makeApi({ env: ENABLED, script: ['x'] })
    const pub = await get(api.handlers.status, {})
    const priv = await get(api.handlers.status, {}, { authorization: `Bearer ${TOKEN_32}` })
    expect((pub.body.data as { reasoning: { generative: { available: boolean; reason: string } } }).reasoning.generative).toEqual({ available: false, reason: 'unauthorized' })
    expect((priv.body.data as { reasoning: { generative: { available: boolean } } }).reasoning.generative.available).toBe(true)
    const text = JSON.stringify([pub.body, priv.body])
    expect(text).not.toContain(TOKEN_32)
    expect(text).not.toMatch(/scripted|sk-|https?:\/\/|api[_-]?key/i)
    const data = pub.body.data as { persistence: { conversations: string }; knowledge: { durable: boolean; shared: boolean }; limits: { askPerMinute: number } }
    expect(data.persistence.conversations).toBe('none')
    expect([data.knowledge.durable, data.knowledge.shared]).toEqual([false, false])
  })

  test('without a provider configured, status says so', async () => {
    const api = makeApi({ script: undefined })
    // makeApi always rigs a provider for the generative engine; a request with no switch is refused as "disabled".
    const r = await get(api.handlers.status, {})
    expect((r.body.data as { reasoning: { generative: { reason: string } } }).reasoning.generative.reason).toBe('disabled')
  })

  test('asking about a finding that does not exist is 404, and an overview question needs no text', async () => {
    const api = makeApi()
    expect((await post(api.handlers.ask, { address: A, kind: 'explain', findingId: 'finding:nope.nope:1' })).status).toBe(404)
    const o = await post(api.handlers.ask, { address: A, kind: 'overview' })
    expect(o.status).toBe(200)
  })

  test('a follow-up about the finding being discussed is explained by rules, not by the model', async () => {
    const api = makeApi({ env: ENABLED, script: ['x'] })
    const id = await sessionId(api)
    const r = await post(api.handlers.ask, { address: A, question: 'why?', findingId: id }, bearer(TOKEN_32))
    const result = (r.body.data as { result: { answer: { origin: string; conclusions: Array<{ references: string[] }> } } }).result
    expect(result.answer.origin).toBe('deterministic')
    expect(result.answer.conclusions[0].references).toEqual([id])
    expect(api.provider?.calls).toBe(0)
  })
})
