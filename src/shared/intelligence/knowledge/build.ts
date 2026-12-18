import type { WalletContext } from '../types.js'
import type { EntityId } from '../ids.js'
import { timeMs } from '../interpretation/records.js'
import type { Finding, InterpretationResult, SessionFinding } from '../interpretation/types.js'
import { fingerprint, stableStringify } from './hash.js'
import { KNOWLEDGE_SCHEMA } from './types.js'
import type { ContractKnowledge, FindingRecord, KnowledgeKey, RetiredFinding, WalletKnowledge } from './types.js'

/** One wallet on one network has one key. The network is part of the wallet id, so wallets never share a key. */
export function knowledgeKey(wallet: EntityId): KnowledgeKey {
  return `knowledge:${wallet}`
}

/**
 * A fingerprint of the facts the findings are computed from. Equal fingerprints mean the same records in the same order with
 * the same statuses, so reprocessing them cannot give a different result. Clocks (when it was read, cache flags) are left out
 * on purpose: reading the same data again is not a change.
 */
export function contextFingerprint(ctx: WalletContext): string {
  const rows = ctx.timeline.map((e) => {
    const tx = ctx.entities.transactions[e.id]
    const ev = ctx.entities.events[e.id]
    return tx
      ? ['tx', e.id, e.hash, e.blockNumber, e.timestamp, tx.status, tx.statusBasis, tx.kind, tx.toKind, tx.method, tx.from?.id ?? null, tx.to?.id ?? null, tx.value?.raw ?? null, tx.approval?.spender.id ?? null, tx.approval?.raw ?? null]
      : ['ev', e.id, e.hash, e.logIndex, e.blockNumber, e.timestamp, ev?.status ?? null, ev?.from?.id ?? null, ev?.to?.id ?? null, ev?.token ?? null, ev?.amount.raw ?? null, ev?.amount.decimals ?? null]
  })
  return fingerprint(
    stableStringify({
      id: ctx.id,
      overall: ctx.provenance.overall,
      activityState: ctx.provenance.activity?.state ?? null,
      gaps: ctx.gaps.map((g) => `${g.code}:${g.scope}`).sort(),
      conflicts: ctx.conflicts.map((c) => c.id).sort(),
      rows,
    }),
  )
}

/** A fingerprint of the conclusions. The revision only moves when this moves. */
export function contentHashOf(findings: Finding[]): string {
  return fingerprint(stableStringify(findings.map((f) => [f.id, f.epistemic, f.type, f.confidence?.level ?? null, f.attributes, f.records, f.missing, f.limitations])))
}

function contractsFrom(ctx: WalletContext, sessions: SessionFinding[]): Record<string, ContractKnowledge> {
  const out: Record<string, ContractKnowledge> = {}
  for (const contract of Object.values(ctx.entities.contracts)) {
    const txs = Object.values(ctx.entities.transactions).filter((t) => t.to?.id === contract.id && t.toKind === 'contract' && t.from?.id === ctx.wallet.id)
    const ordered = ctx.timeline.filter((e) => txs.some((t) => t.id === e.id)).map((e) => ctx.entities.transactions[e.id])
    const stamps = ordered.map((t) => timeMs(t.timestamp)).filter((t): t is number => t !== null)
    const byDay: Record<string, number> = {}
    for (const ms of stamps) {
      const day = new Date(ms).toISOString().slice(0, 10)
      byDay[day] = (byDay[day] ?? 0) + 1
    }
    const methods: Record<string, number> = {}
    for (const t of ordered) methods[t.method ?? ''] = (methods[t.method ?? ''] ?? 0) + 1
    out[contract.id] = {
      id: contract.id,
      address: contract.address.address,
      roles: contract.roles,
      identity: 'unverified',
      protocol: null,
      interactions: ordered.length,
      failedInteractions: ordered.filter((t) => t.status === 'failed').length,
      methods,
      firstInteraction: stamps.length ? new Date(Math.min(...stamps)).toISOString() : null,
      lastInteraction: stamps.length ? new Date(Math.max(...stamps)).toISOString() : null,
      byDay,
      sessions: sessions.filter((s) => s.contracts.includes(contract.id)).map((s) => s.id),
      records: ordered.slice(0, 100).map((t) => t.id),
    }
  }
  return out
}

export interface BuildInput {
  ctx: WalletContext
  result: InterpretationResult
  existing: WalletKnowledge | null
  now: number
  staleAfterMs: number
  fingerprint: string
  contentHash: string
}

const RETIRED_CAP = 100

/** Builds the next snapshot. A finding that survives keeps its `firstSeenRevision`; one that disappears is retired, not erased. */
export function buildSnapshot(input: BuildInput): WalletKnowledge {
  const { ctx, result, existing, now, staleAfterMs } = input
  const at = new Date(now).toISOString()
  const changed = !existing || existing.contentHash !== input.contentHash
  const revision = !existing ? 1 : changed ? existing.revision + 1 : existing.revision

  const findings: Record<string, FindingRecord> = {}
  for (const f of result.findings) {
    const before = existing?.findings[f.id]
    findings[f.id] = { finding: f, firstSeenRevision: before?.firstSeenRevision ?? revision, lastSeenRevision: revision }
  }
  const retired: RetiredFinding[] = (existing?.retired ?? []).filter((r) => !findings[r.id])
  for (const [id, before] of Object.entries(existing?.findings ?? {})) {
    if (!findings[id]) retired.push({ id, type: before.finding.type, epistemic: before.finding.epistemic, retiredAtRevision: revision, reason: 'not-reproduced' })
  }
  const sessions = result.findings.filter((f): f is SessionFinding => f.category === 'session')
  return {
    schema: KNOWLEDGE_SCHEMA,
    key: knowledgeKey(ctx.wallet.id),
    chain: ctx.chain,
    wallet: { id: ctx.wallet.id, address: ctx.wallet.address },
    revision,
    contentHash: input.contentHash,
    createdAt: existing?.createdAt ?? at,
    updatedAt: changed ? at : (existing?.updatedAt ?? at),
    confirmedAt: at,
    staleAfterMs,
    invalidated: null,
    storage: 'cached',
    source: {
      contextId: ctx.id,
      contextGeneratedAt: ctx.generatedAt,
      fingerprint: input.fingerprint,
      overall: ctx.provenance.overall,
      activityState: ctx.provenance.activity?.state ?? null,
      interpretation: { engine: result.engine.id, version: result.engine.version, schema: result.schema },
    },
    sample: result.sample,
    findings,
    retired: retired.slice(-RETIRED_CAP),
    contracts: contractsFrom(ctx, sessions),
    evidence: result.evidence,
    gaps: ctx.gaps,
    conflicts: ctx.conflicts,
    limitations: result.limitations,
  }
}
