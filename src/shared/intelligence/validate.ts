import { parseEntityId, type ParsedEntityId } from './ids.js'
import { CONTEXT_SCHEMA, DATA_SCHEMA, type WalletContext, type WalletDataSet } from './types.js'

/**
 * Runtime validation of the contracts, for the places where data crosses a boundary: a dataset leaving the Data Intelligence
 * Layer, a context leaving the Context Engine as JSON, and anything a later engine or API receives. The TypeScript types say
 * what is expected; these functions check that what arrived really is that, and list every problem they find.
 */
export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const STATES = ['complete', 'partial', 'stale', 'unavailable', 'unverified']
const RESULTS = ['ok', 'empty', 'partial', 'error']
const STATUSES = ['success', 'failed', 'pending', 'unknown']
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

class Check {
  errors: string[] = []
  fail(path: string, message: string) {
    this.errors.push(`${path}: ${message}`)
  }
  id<T extends ParsedEntityId['type']>(path: string, value: unknown, type: T, caip2: string): Extract<ParsedEntityId, { type: T }> | null {
    const parsed = parseEntityId(value)
    if (!parsed || parsed.type !== type) return this.fail(path, `expected a ${type} id`), null
    if (parsed.caip2 !== caip2) return this.fail(path, `belongs to ${parsed.caip2}, expected ${caip2}`), null
    return parsed as Extract<ParsedEntityId, { type: T }>
  }
  raw(path: string, value: unknown) {
    if (typeof value !== 'string' || !/^\d{1,80}$/.test(value)) this.fail(path, 'expected a string of digits')
  }
  time(path: string, value: unknown) {
    if (value !== null && !(typeof value === 'string' && ISO.test(value))) this.fail(path, 'expected an ISO time or null')
  }
  result(path: string, value: unknown, caip2: string, dataCheck: (data: Obj) => void) {
    if (value === null) return
    if (!isObj(value) || !RESULTS.includes(String(value.status))) return this.fail(path, 'not a data result')
    this.provenance(`${path}.provenance`, value.provenance, caip2)
    if (value.status === 'error') {
      if (!isObj(value.error) || typeof value.error.code !== 'string') this.fail(`${path}.error`, 'missing error code')
      return
    }
    if (!isObj(value.data)) return this.fail(`${path}.data`, 'missing data')
    dataCheck(value.data)
  }
  provenance(path: string, value: unknown, caip2: string) {
    if (!isObj(value)) return this.fail(path, 'missing provenance')
    if (!Array.isArray(value.sources) || value.sources.some((s) => !isObj(s) || typeof s.id !== 'string' || typeof s.capability !== 'string')) this.fail(`${path}.sources`, 'invalid sources')
    this.id(`${path}.chain`, value.chain, 'chain', caip2)
    if (!STATES.includes(String(value.state))) this.fail(`${path}.state`, 'invalid state')
    if (value.derivation !== 'direct' && value.derivation !== 'derived') this.fail(`${path}.derivation`, 'invalid derivation')
    this.time(`${path}.retrievedAt`, value.retrievedAt)
    if (!Array.isArray(value.warnings)) this.fail(`${path}.warnings`, 'missing warnings')
  }
  amount(path: string, value: unknown, caip2: string) {
    if (!isObj(value)) return this.fail(path, 'missing amount')
    this.raw(`${path}.raw`, value.raw)
    if (value.decimals !== null && !(Number.isInteger(value.decimals) && (value.decimals as number) >= 0 && (value.decimals as number) <= 36)) this.fail(`${path}.decimals`, 'invalid decimals')
    if (parseEntityId(value.asset)?.caip2 !== caip2) this.fail(`${path}.asset`, 'invalid or foreign asset id')
  }
  party(path: string, value: unknown, caip2: string, allowNull: boolean) {
    if (value === null && allowNull) return
    if (!isObj(value)) return this.fail(path, 'missing party')
    const parsed = this.id(`${path}.id`, value.id, 'address', caip2)
    if (parsed && typeof value.address === 'string' && value.address.toLowerCase() !== parsed.address) this.fail(`${path}.address`, 'does not match its id')
  }
  tx(path: string, value: unknown, caip2: string) {
    if (!isObj(value)) return this.fail(path, 'not an object')
    const parsed = this.id(`${path}.id`, value.id, 'tx', caip2)
    if (parsed && typeof value.hash === 'string' && value.hash.toLowerCase() !== parsed.hash) this.fail(`${path}.hash`, 'does not match its id')
    if (!STATUSES.includes(String(value.status))) this.fail(`${path}.status`, 'invalid status')
    this.time(`${path}.timestamp`, value.timestamp)
    this.party(`${path}.from`, value.from, caip2, true)
    this.party(`${path}.to`, value.to, caip2, true)
    if (value.value !== null) this.amount(`${path}.value`, value.value, caip2)
  }
  event(path: string, value: unknown, caip2: string) {
    if (!isObj(value)) return this.fail(path, 'not an object')
    const parsed = this.id(`${path}.id`, value.id, 'event', caip2)
    const tx = this.id(`${path}.transaction`, value.transaction, 'tx', caip2)
    this.id(`${path}.token`, value.token, 'token', caip2)
    if (parsed && value.logIndex !== parsed.logIndex) this.fail(`${path}.logIndex`, 'does not match its id')
    if (parsed && tx && parsed.hash !== tx.hash) this.fail(`${path}.transaction`, 'is not the transaction of the event hash')
    this.amount(`${path}.amount`, value.amount, caip2)
    this.party(`${path}.from`, value.from, caip2, true)
    this.party(`${path}.to`, value.to, caip2, true)
  }
}

function head(c: Check, value: unknown, schema: string): { obj: Obj; caip2: string } | null {
  if (!isObj(value)) return c.fail('$', 'not an object'), null
  if (value.schema !== schema) c.fail('$.schema', `expected ${schema}`)
  const chain = value.chain
  if (!isObj(chain)) return c.fail('$.chain', 'missing chain'), null
  const parsed = parseEntityId(chain.id)
  if (!parsed || parsed.type !== 'chain' || chain.caip2 !== parsed.caip2) return c.fail('$.chain', 'invalid chain id'), null
  c.party('$.wallet', value.wallet, parsed.caip2, false)
  return { obj: value, caip2: parsed.caip2 }
}

export function validateWalletDataSet(input: unknown): Validation<WalletDataSet> {
  const c = new Check()
  const h = head(c, input, DATA_SCHEMA)
  if (!h) return { ok: false, errors: c.errors }
  const { obj, caip2 } = h
  c.time('$.requestedAt', obj.requestedAt)
  c.result('$.nativeBalance', obj.nativeBalance, caip2, (d) => {
    c.amount('$.nativeBalance.data.amount', d.amount, caip2)
    c.party('$.nativeBalance.data.owner', d.owner, caip2, false)
  })
  c.result('$.tokens', obj.tokens, caip2, (d) => {
    if (!Array.isArray(d.holdings) || !Array.isArray(d.tokens)) return c.fail('$.tokens.data', 'holdings and tokens must be arrays')
    d.holdings.forEach((h, i) => {
      if (!isObj(h)) return c.fail(`$.tokens.data.holdings[${i}]`, 'not an object')
      c.amount(`$.tokens.data.holdings[${i}].amount`, h.amount, caip2)
      c.party(`$.tokens.data.holdings[${i}].owner`, h.owner, caip2, false)
    })
    d.tokens.forEach((t, i) => {
      if (!isObj(t)) return c.fail(`$.tokens.data.tokens[${i}]`, 'not an object')
      c.id(`$.tokens.data.tokens[${i}].id`, t.id, 'token', caip2)
      if (t.identity !== 'unverified') c.fail(`$.tokens.data.tokens[${i}].identity`, 'token identity must be "unverified"')
    })
  })
  c.result('$.activity', obj.activity, caip2, (d) => {
    if (!Array.isArray(d.transactions) || !Array.isArray(d.events) || !Array.isArray(d.order)) return c.fail('$.activity.data', 'transactions, events and order must be arrays')
    d.transactions.forEach((t, i) => c.tx(`$.activity.data.transactions[${i}]`, t, caip2))
    d.events.forEach((e, i) => c.event(`$.activity.data.events[${i}]`, e, caip2))
    const ids = new Set([...(d.transactions as unknown[]), ...(d.events as unknown[])].map((r) => (isObj(r) ? r.id : null)))
    d.order.forEach((id, i) => ids.has(id) || c.fail(`$.activity.data.order[${i}]`, 'id is not among the records'))
  })
  return c.errors.length === 0 ? { ok: true, value: input as WalletDataSet } : { ok: false, errors: c.errors }
}

export function validateWalletContext(input: unknown): Validation<WalletContext> {
  const c = new Check()
  const h = head(c, input, CONTEXT_SCHEMA)
  if (!h) return { ok: false, errors: c.errors }
  const { obj, caip2 } = h
  const entities = obj.entities
  if (!isObj(entities) || !isObj(entities.transactions) || !isObj(entities.events) || !isObj(entities.tokens) || !isObj(entities.contracts) || !Array.isArray(entities.balances)) {
    c.fail('$.entities', 'incomplete')
    return { ok: false, errors: c.errors }
  }
  const txs = entities.transactions
  const evs = entities.events
  const known = new Set<string>([...Object.keys(txs), ...Object.keys(evs), ...Object.keys(entities.tokens), ...Object.keys(entities.contracts)])
  if (isObj(obj.wallet) && typeof obj.wallet.id === 'string') known.add(obj.wallet.id)
  for (const [id, t] of Object.entries(txs)) {
    c.tx(`$.entities.transactions[${id}]`, t, caip2)
    if (isObj(t) && t.id !== id) c.fail(`$.entities.transactions[${id}]`, 'key differs from id')
  }
  for (const [id, e] of Object.entries(evs)) {
    c.event(`$.entities.events[${id}]`, e, caip2)
    if (isObj(e) && e.id !== id) c.fail(`$.entities.events[${id}]`, 'key differs from id')
  }
  if (!Array.isArray(obj.timeline)) c.fail('$.timeline', 'missing')
  else
    obj.timeline.forEach((entry, i) => {
      if (!isObj(entry) || typeof entry.id !== 'string' || !(entry.id in txs || entry.id in evs)) c.fail(`$.timeline[${i}]`, 'refers to an unknown record')
      else if (entry.position !== i) c.fail(`$.timeline[${i}].position`, 'does not match its place')
    })
  if (!isObj(obj.transactionEvents)) c.fail('$.transactionEvents', 'missing')
  else for (const [tx, list] of Object.entries(obj.transactionEvents)) if (!Array.isArray(list) || list.some((id) => typeof id !== 'string' || !(id in evs))) c.fail(`$.transactionEvents[${tx}]`, 'refers to an unknown event')
  if (!Array.isArray(obj.relations)) c.fail('$.relations', 'missing')
  else
    obj.relations.forEach((r, i) => {
      if (!isObj(r) || parseEntityId(r.from)?.caip2 !== caip2 || parseEntityId(r.to)?.caip2 !== caip2) return c.fail(`$.relations[${i}]`, 'endpoints must be ids of this network')
      if (r.resolved === true && !known.has(String(r.to))) c.fail(`$.relations[${i}]`, 'marked resolved but its target is not in the context')
      if (!Array.isArray(r.evidence) || r.evidence.length === 0) c.fail(`$.relations[${i}].evidence`, 'a relation needs evidence')
    })
  if (!Array.isArray(obj.conflicts) || obj.conflicts.some((x) => !isObj(x) || !Array.isArray(x.candidates) || x.candidates.length < 2 || x.resolution !== 'unresolved')) c.fail('$.conflicts', 'invalid')
  if (!Array.isArray(obj.gaps) || !Array.isArray(obj.rejected)) c.fail('$.gaps', 'gaps and rejected must be arrays')
  if (!isObj(obj.sessions) || obj.sessions.status !== 'not-evaluated') c.fail('$.sessions', 'unexpected session state')
  if (!isObj(obj.provenance) || !STATES.includes(String(obj.provenance.overall))) c.fail('$.provenance.overall', 'invalid state')
  return c.errors.length === 0 ? { ok: true, value: input as WalletContext } : { ok: false, errors: c.errors }
}
