import type { ContextConsumer, ContextEnricher, EngineOutcome, WalletContext } from '../types.js'
import { ALL_RULES } from './rules.js'
import { classifyAll } from './classify.js'
import { assessSample, detectPatterns, summaryFact } from './patterns.js'
import { EvidenceBook, buildView } from './records.js'
import { detectSessionFindings } from './sessions.js'
import { INTERPRETATION_SCHEMA } from './types.js'
import type { Finding, InterpretationResult } from './types.js'

export const INTERPRETATION_ENGINE = { id: 'meridian.interpretation-engine', version: '1.0.0' } as const
/** The key under `context.extensions` where the result is written. */
export const INTERPRETATION_NAMESPACE = 'interpretation'

export interface InterpretOptions {
  now?: () => number
}

/**
 * The Interpretation Engine: a pure function from a wallet context to findings. It reads the context and nothing else (no
 * RPC, no indexer, no clock apart from the stamp), so the same context always gives the same findings and ids.
 * It never changes the context; the result is returned, and an enricher may store it under `extensions.interpretation`.
 */
export function interpretContext(ctx: WalletContext, options: InterpretOptions = {}): InterpretationResult {
  const view = buildView(ctx)
  const book = new EvidenceBook(ctx)
  const sample = assessSample(view)
  const classifications = classifyAll(view, book)
  const sessions = detectSessionFindings(view, book)
  const { patterns, anomalies, facts } = detectPatterns(view, book, sample)
  const observations = view.entries.length ? [summaryFact(view, book, sample), ...facts] : facts

  const findings: Finding[] = []
  const seen = new Set<string>()
  for (const f of [...classifications, ...sessions, ...patterns, ...anomalies, ...observations]) {
    // Two findings with one id would be one conclusion stated twice; the first one stands.
    if (seen.has(f.id)) continue
    seen.add(f.id)
    findings.push(f)
  }
  return {
    schema: INTERPRETATION_SCHEMA,
    engine: INTERPRETATION_ENGINE,
    context: { id: ctx.id, generatedAt: ctx.generatedAt, chain: ctx.chain.id, wallet: ctx.wallet.id },
    generatedAt: new Date((options.now ?? Date.now)()).toISOString(),
    sample,
    findings,
    evidence: book.records,
    rules: ALL_RULES,
    limitations: [
      'Classifications rest on addresses, statuses and method names reported by the indexer. Contracts are not read or verified.',
      'Only the loaded history is analysed. It may not be the full history of the wallet.',
      'Sessions and patterns describe what the records show, not why the wallet did it.',
      ...sample.reasons,
    ],
  }
}

/** The result already stored on a context by the enricher, when it belongs to that very context. */
export function readInterpretation(ctx: WalletContext): InterpretationResult | null {
  const stored = ctx.extensions[INTERPRETATION_NAMESPACE] as Partial<InterpretationResult> | undefined
  if (!stored || stored.schema !== INTERPRETATION_SCHEMA) return null
  if (stored.context?.id !== ctx.id || stored.context.generatedAt !== ctx.generatedAt) return null
  return stored as InterpretationResult
}

/** Adds the interpretation to `extensions.interpretation` through the Context Engine's own enricher contract. */
export function createInterpretationEnricher(options: InterpretOptions = {}): ContextEnricher {
  return {
    id: 'meridian.interpretation-enricher/1',
    namespace: INTERPRETATION_NAMESPACE,
    enrich: (context) => interpretContext(context, options),
  }
}

/** The Interpretation Engine as a `ContextConsumer`. It reuses a result already on the context instead of computing again. */
export function createInterpretationEngine(options: InterpretOptions = {}): ContextConsumer<InterpretationResult> {
  return {
    id: INTERPRETATION_ENGINE.id,
    version: INTERPRETATION_ENGINE.version,
    consume(context): Promise<EngineOutcome<InterpretationResult>> {
      const provenance = [context.provenance.activity, context.provenance.tokens, context.provenance.nativeBalance].filter((p): p is NonNullable<typeof p> => p !== null)
      try {
        const value = readInterpretation(context) ?? interpretContext(context, options)
        const evidence = [...new Set(value.findings.flatMap((f) => f.records))].map((entity) => ({ entity }))
        const degraded = context.provenance.overall === 'unavailable' || context.provenance.overall === 'stale' || context.provenance.overall === 'partial'
        const status = context.timeline.length === 0 && !context.gaps.some((g) => g.code === 'section-unavailable') ? 'empty' : degraded ? 'partial' : 'ok'
        return Promise.resolve({ status, value, evidence, provenance })
      } catch {
        return Promise.resolve({ status: 'error', error: { code: 'interpretation_failed', message: 'The interpretation could not be computed.' }, provenance })
      }
    },
  }
}
