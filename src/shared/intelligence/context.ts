import { compareObservations, findConflict } from './reconcile.js'
import { entityId, parseEntityId, type EntityId } from './ids.js'
import {
  CONTEXT_SCHEMA,
  type CanonicalBalance,
  type CanonicalEvent,
  type CanonicalToken,
  type CanonicalTransaction,
  type Conflict,
  type ContextEnricher,
  type ContractEntity,
  type DataResult,
  type DataState,
  type Evidence,
  type Gap,
  type Party,
  type Provenance,
  type RejectedRecord,
  type Relation,
  type SourceRef,
  type TimelineEntry,
  type WalletContext,
  type WalletDataSet,
} from './types.js'

/**
 * The Context Engine: relates the normalized records of one wallet on one network into a structured context.
 *
 * What it does: links events to their transaction by hash and log index, links transactions to the contract they call,
 * keeps the timeline in the order the source returned it, lists what is missing (gaps) and what disagrees (conflicts),
 * and carries the provenance of every dataset.
 *
 * What it never does:
 *  - merge or drop transactions because they look alike (same value, same minute, same contract). Only an identical id
 *    (same hash, or same hash and log index) is the same record.
 *  - relate two wallets, or a wallet to a contract it merely shares with someone else. A relation exists only where a record
 *    states it (a from or to address, a hash, a token contract).
 *  - treat the same address on two networks as one entity: the network is part of every id.
 *  - choose between disagreeing values, or hide a failed source behind an empty result.
 *  - interpret: it does not say what an activity means, and it does not group activities into sessions.
 */
export interface ContextOptions {
  now?: () => number
  /** Adds namespaced blocks to `extensions`. They can never change the core fields. */
  enrichers?: ContextEnricher[]
  /** Records of another source about the same wallet. They are compared with the main source and conflicts are kept. */
  extra?: Array<{ source: SourceRef; transactions?: CanonicalTransaction[]; events?: CanonicalEvent[]; tokens?: CanonicalToken[] }>
}

export class ContextError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ContextError'
  }
}

const STATE_ORDER: DataState[] = ['unavailable', 'stale', 'partial', 'unverified', 'complete']

function worst(states: DataState[]): DataState {
  return states.length === 0 ? 'unavailable' : (STATE_ORDER.find((s) => states.includes(s)) ?? 'complete')
}

function payload<T>(result: DataResult<T> | null): T | null {
  return result && result.status !== 'error' ? result.data : null
}

function sourceFor(result: DataResult<unknown> | null, capability: SourceRef['capability']): SourceRef {
  return result?.provenance.sources.find((s) => s.capability === capability) ?? { id: 'unknown', capability }
}

function touches(wallet: EntityId, a: Party | null, b: Party | null): boolean {
  return a?.id === wallet || b?.id === wallet
}

export function buildWalletContext(data: WalletDataSet, options: ContextOptions = {}): WalletContext {
  const now = options.now ?? Date.now
  const walletParsed = parseEntityId(data.wallet.id)
  if (!walletParsed || walletParsed.type !== 'address' || walletParsed.caip2 !== data.chain.caip2 || data.chain.id !== entityId.chain(data.chain.caip2)) {
    throw new ContextError('The wallet and the chain of the dataset do not describe the same network.')
  }
  const caip2 = data.chain.caip2
  const wallet = data.wallet.id
  const rejected: RejectedRecord[] = []
  const gaps: Gap[] = []
  const conflicts: Conflict[] = []

  const reject = (id: string, reason: RejectedRecord['reason'], detail: string) => rejected.push({ id, reason, detail })
  const inNetwork = (id: EntityId, label: string): boolean => {
    const parsed = parseEntityId(id)
    if (!parsed) return reject(label, 'invalid-id', 'The id is not a valid entity id.'), false
    if (parsed.caip2 !== caip2) return reject(label, 'other-network', `The record belongs to ${parsed.caip2}, not ${caip2}.`), false
    return true
  }

  const activity = payload(data.activity)
  const tokenData = payload(data.tokens)
  const balance = payload(data.nativeBalance)
  const txSource = sourceFor(data.activity, 'account-transactions')
  const eventSource = sourceFor(data.activity, 'token-transfers')
  const tokenSource = sourceFor(data.tokens, 'token-holdings')

  /* ----- transactions: network and wallet isolation, then identical-id merge ----- */
  const txVersions = new Map<string, Array<{ record: CanonicalTransaction; origin: SourceRef; observedAs: string }>>()
  const addTx = (tx: CanonicalTransaction, origin: SourceRef, observedAs: string) => {
    if (!inNetwork(tx.id, tx.id) || !inNetwork(tx.chain, tx.id)) return
    if (!touches(wallet, tx.from, tx.to)) return reject(tx.id, 'wallet-not-party', 'The wallet is neither the sender nor the recipient.')
    txVersions.set(tx.id, [...(txVersions.get(tx.id) ?? []), { record: tx, origin, observedAs }])
  }
  for (const tx of activity?.transactions ?? []) addTx(tx, txSource, 'transaction list')
  for (const x of options.extra ?? []) for (const tx of x.transactions ?? []) addTx(tx, x.source, `${x.source.id} transaction list`)

  const eventVersions = new Map<string, Array<{ record: CanonicalEvent; origin: SourceRef; observedAs: string }>>()
  const addEvent = (ev: CanonicalEvent, origin: SourceRef, observedAs: string) => {
    if (!inNetwork(ev.id, ev.id) || !inNetwork(ev.chain, ev.id) || !inNetwork(ev.token, ev.id) || !inNetwork(ev.transaction, ev.id)) return
    if (!touches(wallet, ev.from, ev.to)) return reject(ev.id, 'wallet-not-party', 'The wallet is neither the sender nor the recipient of the transfer.')
    eventVersions.set(ev.id, [...(eventVersions.get(ev.id) ?? []), { record: ev, origin, observedAs }])
  }
  for (const ev of activity?.events ?? []) addEvent(ev, eventSource, 'token transfer list')
  for (const x of options.extra ?? []) for (const ev of x.events ?? []) addEvent(ev, x.source, `${x.source.id} transfer list`)

  const tokenVersions = new Map<string, Array<{ record: CanonicalToken; origin: SourceRef; observedAs: string }>>()
  const addToken = (t: CanonicalToken, origin: SourceRef, observedAs: string) => {
    if (!inNetwork(t.id, t.id) || !inNetwork(t.chain, t.id)) return
    tokenVersions.set(t.id, [...(tokenVersions.get(t.id) ?? []), { record: t, origin, observedAs }])
  }
  for (const t of tokenData?.tokens ?? []) addToken(t, tokenSource, 'token holdings list')
  for (const x of options.extra ?? []) for (const t of x.tokens ?? []) addToken(t, x.source, `${x.source.id} token list`)

  // Tokens seen only through a transfer event: the event states the contract, a symbol and decimals, and nothing else.
  for (const versions of eventVersions.values()) {
    for (const { record: ev, origin } of versions) {
      const parsed = parseEntityId(ev.token)
      if (!parsed || parsed.type !== 'token') continue
      addToken(
        {
          id: ev.token,
          chain: data.chain.id,
          contract: { id: entityId.address(caip2, parsed.address), address: parsed.address },
          standard: 'ERC-20',
          name: null,
          symbol: ev.amount.symbol,
          decimals: ev.amount.decimals,
          logoUrl: null,
          identity: 'unverified',
          flags: ['missing-metadata'],
        },
        origin,
        'transfer event',
      )
    }
  }

  /* ----- entities: the first observation is the base; disagreements become conflicts ----- */
  const entitySources: Record<string, SourceRef[]> = {}
  const note = (id: string, source: SourceRef) => {
    const list = (entitySources[id] ??= [])
    if (!list.some((s) => s.id === source.id && s.capability === source.capability)) list.push(source)
  }

  const transactions: Record<string, CanonicalTransaction> = {}
  for (const [id, versions] of txVersions) {
    transactions[id] = versions[0].record
    for (const v of versions) note(id, v.origin)
    conflicts.push(
      ...compareObservations(id, versions, {
        status: (r) => r.status,
        timestamp: (r) => r.timestamp,
        from: (r) => r.from?.id ?? null,
        to: (r) => r.to?.id ?? null,
        value: (r) => r.value?.raw ?? null,
        block: (r) => r.block?.number ?? null,
        method: (r) => r.method,
      }),
    )
  }
  const events: Record<string, CanonicalEvent> = {}
  for (const [id, versions] of eventVersions) {
    events[id] = versions[0].record
    for (const v of versions) note(id, v.origin)
    conflicts.push(
      ...compareObservations(id, versions, {
        amount: (r) => r.amount.raw,
        decimals: (r) => r.amount.decimals,
        from: (r) => r.from?.id ?? null,
        to: (r) => r.to?.id ?? null,
      }),
    )
  }
  const tokens: Record<string, CanonicalToken> = {}
  for (const [id, versions] of tokenVersions) {
    // The holdings list is the base when present; an event-only observation is the base otherwise.
    tokens[id] = versions[0].record
    for (const v of versions) note(id, v.origin)
    conflicts.push(
      ...compareObservations(id, versions, {
        symbol: (r) => r.symbol,
        decimals: (r) => r.decimals,
        name: (r) => r.name,
      }),
    )
  }

  // An ERC-20 transfer event is only recorded for a transaction that succeeded. A failed status next to an event is a disagreement.
  for (const ev of Object.values(events)) {
    const tx = transactions[ev.transaction]
    const failed = ev.status === 'failed' || tx?.status === 'failed'
    if (failed) {
      const found = findConflict(ev.id, 'status', [
        { value: 'success', origin: eventSource, observedAs: 'a transfer event exists (events are only recorded for successful transactions)' },
        { value: 'failed', origin: txSource, observedAs: 'the transaction status reported by the source' },
      ])
      if (found) conflicts.push(found)
    }
  }

  /* ----- contracts ----- */
  const contracts: Record<string, ContractEntity> = {}
  const addContract = (party: Party | null, role: ContractEntity['roles'][number]) => {
    if (!party) return
    const c = (contracts[party.id] ??= { id: party.id, address: party, roles: [], identity: 'unverified' })
    if (!c.roles.includes(role)) c.roles.push(role)
  }
  for (const tx of Object.values(transactions)) if (tx.toKind === 'contract') addContract(tx.to, 'call-target')
  for (const t of Object.values(tokens)) addContract(t.contract, 'token')

  /* ----- balances ----- */
  const balances: CanonicalBalance[] = []
  for (const b of [...(balance ? [balance] : []), ...(tokenData?.holdings ?? [])]) {
    if (!inNetwork(b.amount.asset, b.id)) continue
    if (b.owner.id !== wallet) {
      reject(b.id, 'wallet-not-party', 'The balance belongs to another wallet.')
      continue
    }
    balances.push(b)
  }

  /* ----- relations: only where a record states them ----- */
  const relations: Relation[] = []
  const seen = new Set<string>()
  const relate = (type: Relation['type'], from: EntityId, to: EntityId, resolved: boolean, evidence: Evidence[]) => {
    const id = `${type}|${from}|${to}`
    if (seen.has(id)) return
    seen.add(id)
    relations.push({ id, type, from, to, resolved, evidence })
  }
  for (const ev of Object.values(events)) {
    relate('event-in-transaction', ev.id, ev.transaction, ev.transaction in transactions, [{ source: eventSource, fields: { hash: ev.hash, logIndex: ev.logIndex } }])
    relate('event-of-token', ev.id, ev.token, ev.token in tokens, [{ source: eventSource, fields: { tokenContract: parseEntityId(ev.token)?.type === 'token' ? parseEntityId(ev.token)?.type === 'token' ? (parseEntityId(ev.token) as { address: string }).address : null : null } }])
    if (touches(wallet, ev.from, ev.to)) {
      const role = ev.from?.id === wallet && ev.to?.id === wallet ? 'both' : ev.from?.id === wallet ? 'sender' : 'recipient'
      relate('wallet-party-to-event', wallet, ev.id, true, [{ source: eventSource, fields: { role, from: ev.from?.address ?? null, to: ev.to?.address ?? null } }])
    }
  }
  for (const tx of Object.values(transactions)) {
    if (tx.from?.id === wallet) relate('wallet-initiated-transaction', wallet, tx.id, true, [{ source: txSource, fields: { from: tx.from.address, hash: tx.hash } }])
    if (tx.toKind === 'contract' && tx.to) relate('transaction-targets-contract', tx.id, tx.to.id, true, [{ source: txSource, fields: { to: tx.to.address, toKind: tx.toKind, method: tx.method } }])
  }
  for (const h of tokenData?.holdings ?? []) {
    if (h.owner.id === wallet) relate('wallet-holds-token', wallet, h.amount.asset, h.amount.asset in tokens, [{ source: tokenSource, fields: { raw: h.amount.raw } }])
  }

  /* ----- transaction to events, by hash; events in log index order ----- */
  const transactionEvents: Record<string, EntityId[]> = {}
  for (const ev of Object.values(events)) (transactionEvents[ev.transaction] ??= []).push(ev.id)
  for (const list of Object.values(transactionEvents)) list.sort((a, b) => (events[a]?.logIndex ?? 0) - (events[b]?.logIndex ?? 0))

  /* ----- timeline: the order of the source, one entry per record, nothing merged ----- */
  const timeline: TimelineEntry[] = []
  const ordinals = new Map<string, number>()
  const order = activity?.order ?? []
  const listed = new Set<string>()
  const pushEntry = (id: EntityId) => {
    if (listed.has(id)) return
    const tx = transactions[id]
    const ev = events[id]
    if (!tx && !ev) return
    listed.add(id)
    const transaction = tx ? tx.id : ev.transaction
    if (!ordinals.has(transaction)) ordinals.set(transaction, ordinals.size)
    const position = timeline.length
    const counterpartyParty = tx ? tx.to : ev ? ev.to : null
    timeline.push({
      position,
      id,
      type: tx ? 'transaction' : 'event',
      transaction,
      hash: tx ? tx.hash : ev.hash,
      logIndex: tx ? null : ev.logIndex,
      blockNumber: (tx ? tx.block : ev ? ev.block : null)?.number ?? null,
      timestamp: tx ? tx.timestamp : (ev.timestamp ?? null),
      anchor: {
        sequence: position,
        transactionOrdinal: ordinals.get(transaction) ?? 0,
        counterparty: tx ? (tx.toKind === 'contract' && counterpartyParty ? counterpartyParty.id : null) : ev ? ev.token : null,
        methodName: tx ? tx.method : (ev.method ?? null),
      },
    })
  }
  for (const id of order) pushEntry(id)
  for (const id of [...Object.keys(transactions), ...Object.keys(events)]) pushEntry(id) // anything the order list missed, last

  /* ----- gaps: what is missing, said explicitly ----- */
  const sections = [
    ['nativeBalance', data.nativeBalance],
    ['tokens', data.tokens],
    ['activity', data.activity],
  ] as const
  for (const [scope, result] of sections) {
    if (!result) continue
    if (result.status === 'error') gaps.push({ code: 'section-unavailable', scope, subjects: [], detail: `${scope} could not be read (${result.error.code}). This is not an empty result.` })
    if (result.provenance.state === 'stale') gaps.push({ code: 'stale-reading', scope, subjects: [], detail: `${scope} is the last good reading; the latest update failed.` })
    for (const w of result.provenance.warnings) if (w.code === 'history-incomplete' || w.code === 'indexer-may-lag') gaps.push({ code: w.code, scope, subjects: [], detail: w.detail })
    for (const w of result.provenance.warnings) if (w.code === 'partial-source') gaps.push({ code: 'history-incomplete', scope, subjects: [], detail: w.detail })
    for (const w of result.provenance.warnings) if (w.code === 'records-dropped') gaps.push({ code: 'records-dropped', scope, subjects: [], detail: w.detail })
  }
  const orphans = Object.values(events).filter((e) => !(e.transaction in transactions))
  if (orphans.length > 0) gaps.push({ code: 'event-transaction-not-loaded', scope: 'activity', subjects: orphans.map((e) => e.id), detail: 'These events belong to transactions that are not in the loaded history.' })
  const unverified = Object.keys(tokens)
  if (unverified.length > 0) gaps.push({ code: 'token-metadata-unverified', scope: 'tokens', subjects: unverified, detail: 'Token names, symbols and decimals are set by the token creators and are not verified.' })
  const missing = Object.values(tokens).filter((t) => t.name === null || t.symbol === null || t.decimals === null)
  if (missing.length > 0) gaps.push({ code: 'token-metadata-missing', scope: 'tokens', subjects: missing.map((t) => t.id), detail: 'The source did not give a name, a symbol or decimals for these tokens.' })

  const provenance = { nativeBalance: data.nativeBalance?.provenance ?? null, tokens: data.tokens?.provenance ?? null, activity: data.activity?.provenance ?? null }
  const present: Provenance[] = Object.values(provenance).filter((p): p is Provenance => p !== null)
  const context: WalletContext = {
    schema: CONTEXT_SCHEMA,
    id: `context:${caip2}:${walletParsed.address}`,
    generatedAt: new Date(now()).toISOString(),
    chain: data.chain,
    wallet: data.wallet,
    entities: { transactions, events, tokens, contracts, balances },
    entitySources,
    transactionEvents,
    relations,
    timeline,
    gaps,
    conflicts,
    rejected,
    provenance: { ...provenance, overall: worst(present.map((p) => p.state)) },
    sessions: { status: 'not-evaluated', sessions: [] },
    extensions: {},
  }
  const used = new Set<string>()
  for (const enricher of options.enrichers ?? []) {
    if (used.has(enricher.namespace)) {
      gaps.push({ code: 'enricher-skipped', scope: 'context', subjects: [], detail: `Enricher "${enricher.id}" was skipped: the namespace "${enricher.namespace}" is already used.` })
      continue
    }
    used.add(enricher.namespace)
    try {
      context.extensions[enricher.namespace] = enricher.enrich(context)
    } catch {
      gaps.push({ code: 'enricher-skipped', scope: 'context', subjects: [], detail: `Enricher "${enricher.id}" failed and was skipped.` })
    }
  }
  return context
}
