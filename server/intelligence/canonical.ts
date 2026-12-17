import { entityId, type EntityId } from '../../src/shared/intelligence/ids.js'
import type {
  ActivityDatasetData,
  Amount,
  CanonicalBalance,
  CanonicalEvent,
  CanonicalToken,
  CanonicalTransaction,
  DataResult,
  DataState,
  DataWarning,
  FailureCode,
  Party,
  Provenance,
  SourceRef,
  TokenHoldingsData,
} from '../../src/shared/intelligence/types.js'
import { newestFirst } from '../../src/shared/activity.js'
import type { ActivityItem, NativeBalance, Section, TokensData } from '../../src/shared/wallet.js'
import type { ActivityParts } from '../engine/engine.js'
import { SAFE_MESSAGES } from '../engine/errors.js'

/**
 * Normalization into the canonical model. This is the only place that turns what the sources gave (through the engine's
 * validated sections) into canonical records and a DataResult with provenance. Nothing is invented: a field the source did
 * not give stays null, a reported zero stays "0", and amounts stay exact digit strings.
 */
export interface MapContext {
  caip2: string
  chainEntity: EntityId
  wallet: Party
  /** The source that answered each capability. */
  source: (capability: SourceRef['capability']) => SourceRef
}

const FAILURES: FailureCode[] = ['provider_timeout', 'provider_rate_limited', 'provider_blocked', 'provider_unavailable', 'provider_bad_response', 'provider_disabled']
const failureCode = (code: string): FailureCode => (FAILURES.find((f) => f === code) ?? 'internal_error')

export function party(caip2: string, address: string): Party {
  return { id: entityId.address(caip2, address), address }
}

function provenance(ctx: MapContext, sources: SourceRef[], state: DataState, warnings: DataWarning[], section: Section<unknown>): Provenance {
  return {
    sources,
    chain: ctx.chainEntity,
    subject: ctx.wallet.id,
    retrievedAt: section.status === 'ok' ? section.fetchedAt : null,
    derivation: 'direct',
    state,
    warnings,
    cached: section.cached,
  }
}

function failed(ctx: MapContext, sources: SourceRef[], section: Extract<Section<unknown>, { status: 'error' }>): DataResult<never> {
  const code = failureCode(section.error.code)
  return {
    status: 'error',
    error: { code, message: SAFE_MESSAGES[section.error.code] },
    provenance: provenance(ctx, sources, 'unavailable', [{ code: 'section-failed', detail: `The source failed (${code}). This is not an empty result.` }], section),
  }
}

function staleWarning(section: Extract<Section<unknown>, { status: 'ok' }>): DataWarning[] {
  return section.stale ? [{ code: 'stale-reading', detail: `The latest update failed (${section.stale.code}); this is the last good reading.` }] : []
}

/* ----- native balance ----- */

export function mapBalance(section: Section<NativeBalance>, ctx: MapContext): DataResult<CanonicalBalance> {
  const sources = [ctx.source('native-balance')]
  if (section.status === 'error') return failed(ctx, sources, section)
  const native = entityId.native(ctx.caip2)
  const balance: CanonicalBalance = {
    id: `balance:${ctx.caip2}:${ctx.wallet.address.toLowerCase()}:native`,
    owner: ctx.wallet,
    // A balance of zero is a reported value ("0"), never an empty result.
    amount: { raw: section.data.raw, decimals: section.data.decimals, symbol: section.data.symbol, asset: native },
    observedAt: section.fetchedAt,
  }
  return { status: 'ok', data: balance, provenance: provenance(ctx, sources, section.stale ? 'stale' : 'complete', staleWarning(section), section) }
}

/* ----- token holdings ----- */

export function mapTokens(section: Section<TokensData>, ctx: MapContext): DataResult<TokenHoldingsData> {
  const sources = [ctx.source('token-holdings')]
  if (section.status === 'error') return failed(ctx, sources, section)
  const tokens: CanonicalToken[] = []
  const holdings: CanonicalBalance[] = []
  for (const t of section.data.items) {
    const id = entityId.token(ctx.caip2, t.contract)
    tokens.push({
      id,
      chain: ctx.chainEntity,
      contract: party(ctx.caip2, t.contract),
      standard: 'ERC-20',
      name: t.name,
      symbol: t.symbol,
      decimals: t.decimals,
      logoUrl: t.logoUrl,
      identity: 'unverified',
      flags: [...t.flags],
    })
    holdings.push({
      id: `balance:${ctx.caip2}:${ctx.wallet.address.toLowerCase()}:${t.contract.toLowerCase()}`,
      owner: ctx.wallet,
      amount: { raw: t.raw, decimals: t.decimals, symbol: t.symbol, asset: id },
      observedAt: section.fetchedAt,
    })
  }
  const data: TokenHoldingsData = { holdings, tokens, nextCursor: section.data.nextCursor, dropped: section.data.dropped }
  const warnings: DataWarning[] = [...staleWarning(section)]
  if (!section.data.complete) warnings.push({ code: 'partial-source', detail: 'More token pages exist; this is not the full list.' })
  if (section.data.dropped > 0) warnings.push({ code: 'records-dropped', detail: `${section.data.dropped} rows were dropped because they were malformed or repeated.` })
  if (tokens.length > 0) warnings.push({ code: 'metadata-unverified', detail: 'Token names, symbols and decimals are set by the token creators and are not verified.' })
  const state: DataState = section.stale ? 'stale' : !section.data.complete ? 'partial' : tokens.length > 0 ? 'unverified' : 'complete'
  // Nothing found and the list is complete: the source answered "no tokens". That is an answer, not a failure.
  const status = tokens.length === 0 && section.data.complete && section.data.dropped === 0 ? 'empty' : section.data.complete ? 'ok' : 'partial'
  return { status, data, provenance: provenance(ctx, sources, state, warnings, section) }
}

/* ----- activity: transactions and their events ----- */

function amountOf(ctx: MapContext, item: ActivityItem): Amount | null {
  if (item.logIndex !== null) {
    if (!item.asset?.contract) return null
    return { raw: item.asset.raw, decimals: item.asset.decimals, symbol: item.asset.symbol, asset: entityId.token(ctx.caip2, item.asset.contract) }
  }
  return item.valueRaw === null ? null : { raw: item.valueRaw, decimals: 18, symbol: 'ETH', asset: entityId.native(ctx.caip2) }
}

function transactionOf(ctx: MapContext, item: ActivityItem): CanonicalTransaction {
  return {
    id: entityId.tx(ctx.caip2, item.hash),
    chain: ctx.chainEntity,
    hash: item.hash,
    block: item.blockNumber === null ? null : { id: entityId.block(ctx.caip2, item.blockNumber), number: item.blockNumber },
    timestamp: item.timestamp,
    from: item.from ? party(ctx.caip2, item.from) : null,
    to: item.to ? party(ctx.caip2, item.to) : null,
    toKind: item.kind === 'contract-call' || item.kind === 'contract-creation' ? 'contract' : 'unknown',
    value: amountOf(ctx, item),
    method: item.method,
    kind: item.kind === 'token-transfer' ? 'unknown' : item.kind,
    status: item.status,
    statusBasis: item.statusBasis,
    statusDetail: item.statusDetail,
    approval: item.approval ? { spender: party(ctx.caip2, item.approval.spender), kind: item.approval.kind, raw: item.approval.raw } : null,
  }
}

function eventOf(ctx: MapContext, item: ActivityItem): CanonicalEvent | null {
  const amount = amountOf(ctx, item)
  if (item.logIndex === null || !amount || !item.asset?.contract) return null
  return {
    id: entityId.event(ctx.caip2, item.hash, item.logIndex),
    chain: ctx.chainEntity,
    transaction: entityId.tx(ctx.caip2, item.hash),
    hash: item.hash,
    logIndex: item.logIndex,
    type: 'erc20-transfer',
    token: entityId.token(ctx.caip2, item.asset.contract),
    from: item.from ? party(ctx.caip2, item.from) : null,
    to: item.to ? party(ctx.caip2, item.to) : null,
    amount,
    block: item.blockNumber === null ? null : { id: entityId.block(ctx.caip2, item.blockNumber), number: item.blockNumber },
    timestamp: item.timestamp,
    status: item.status,
    statusBasis: item.statusBasis,
    method: item.method,
  }
}

/**
 * Transactions and token transfer events are separate records here, related by hash. Nothing the screens merge for display
 * is merged: a plain token call is its transaction record AND its transfer event, each with the status the source gave it.
 */
export function mapActivity(section: Section<ActivityParts>, ctx: MapContext): DataResult<ActivityDatasetData> {
  const sources = [ctx.source('account-transactions'), ctx.source('token-transfers')]
  if (section.status === 'error') return failed(ctx, sources, section)
  const transactions: CanonicalTransaction[] = []
  const events: CanonicalEvent[] = []
  const order: EntityId[] = []
  let dropped = section.data.dropped
  const rows = [...section.data.transactions, ...section.data.transfers].sort(newestFirst)
  for (const item of rows) {
    if (item.logIndex === null) {
      const tx = transactionOf(ctx, item)
      transactions.push(tx)
      order.push(tx.id)
    } else {
      const ev = eventOf(ctx, item)
      if (ev) {
        events.push(ev)
        order.push(ev.id)
      } else dropped += 1
    }
  }
  const data: ActivityDatasetData = { transactions, events, order, nextCursor: section.data.nextCursor, dropped }
  // The warnings of the dataset: history is never presented as complete, and a failed list is named.
  const warnings: DataWarning[] = [...staleWarning(section), { code: 'indexer-may-lag', detail: 'The indexer can be behind the chain; recent activity may not be listed yet.' }]
  if (!section.data.complete) warnings.push({ code: 'history-incomplete', detail: 'More history exists beyond the loaded pages, or a list failed.' })
  for (const w of section.data.warnings) warnings.push({ code: 'partial-source', detail: `One of the two history lists failed (${w.code}); its rows are missing.` })
  if (dropped > 0) warnings.push({ code: 'records-dropped', detail: `${dropped} rows were dropped because they were malformed or repeated.` })
  const hasFailedList = section.data.warnings.length > 0
  const state: DataState = section.stale ? 'stale' : !section.data.complete || hasFailedList ? 'partial' : 'complete'
  const status = order.length === 0 && section.data.complete && !hasFailedList && dropped === 0 ? 'empty' : section.data.complete && !hasFailedList ? 'ok' : 'partial'
  return { status, data, provenance: provenance(ctx, sources, state, warnings, section) }
}
