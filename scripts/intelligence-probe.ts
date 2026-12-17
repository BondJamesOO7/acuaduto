/**
 * Developer tool: builds the Intelligence Core context for one wallet from the REAL sources (Base Sepolia RPC and the
 * Blockscout public API), then interprets it and stores it as knowledge. It only reads. Usage:
 *   bun run scripts/intelligence-probe.ts 0xYourAddress
 */
import { createInterpretationEnricher } from '../src/shared/intelligence/interpretation/engine'
import { validateInterpretationResult } from '../src/shared/intelligence/interpretation/validate'
import { InMemoryKnowledgeRepository } from '../src/shared/intelligence/knowledge/repository'
import { createKnowledgeEngine } from '../src/shared/intelligence/knowledge/engine'
import { toAiReadyInput } from '../src/shared/intelligence/knowledge/ai'
import { validateWalletContext } from '../src/shared/intelligence/validate'
import { createRuntime } from '../server/engine/handler'
import { createDataLayerFor, getWalletContext } from '../server/intelligence/index'

const address = process.argv[2]
if (!address) {
  console.error('Usage: bun run scripts/intelligence-probe.ts <address>')
  process.exit(1)
}
const layer = createDataLayerFor(createRuntime())
const context = await getWalletContext(layer, { chain: 'base-sepolia', address }, { enrichers: [createInterpretationEnricher()] })
const roundTrip = validateWalletContext(JSON.parse(JSON.stringify(context)))
const e = context.entities
console.log('context', context.id, 'overall', context.provenance.overall)
console.log('context validation after JSON round trip:', roundTrip.ok ? 'ok' : roundTrip.errors.slice(0, 5))
console.log('entities', { transactions: Object.keys(e.transactions).length, events: Object.keys(e.events).length, tokens: Object.keys(e.tokens).length, contracts: Object.keys(e.contracts).length }, 'relations', context.relations.length, 'timeline', context.timeline.length, 'conflicts', context.conflicts.length, 'rejected', context.rejected.length)

const interp = validateInterpretationResult(JSON.parse(JSON.stringify(context.extensions.interpretation)))
console.log('interpretation validation:', interp.ok ? 'ok' : interp.errors.slice(0, 5))
if (interp.ok) {
  const r = interp.value
  const count = (key: (f: (typeof r.findings)[number]) => string) => r.findings.reduce<Record<string, number>>((m, f) => ((m[key(f)] = (m[key(f)] ?? 0) + 1), m), {})
  console.log('sample', r.sample.level, `${r.sample.walletTransactions} wallet txs, ${r.sample.events} events, history ${r.sample.historyComplete ? 'complete' : 'incomplete'}`)
  console.log('findings', r.findings.length, count((f) => f.epistemic), count((f) => f.category))
  console.log('types', count((f) => f.type))
  for (const f of r.findings.filter((x) => x.category === 'session' || x.category === 'pattern' || x.category === 'anomaly').slice(0, 8)) {
    console.log(` - [${f.epistemic}/${f.confidence?.level}] ${f.type}: ${f.description.slice(0, 150)}`)
  }
}

const engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository() })
const first = await engine.ingest(context)
const again = await engine.ingest(context)
console.log('knowledge ingest:', first.status, '-> again:', again.status, again.status === 'unchanged' ? again.reason : '')
if (first.status === 'created') {
  const view = await engine.view(first.knowledge.key)
  console.log('top contracts', view?.contractsByFrequency({ limit: 3 }).items.map((c) => `${c.address.slice(0, 10)}…x${c.interactions}`))
  console.log('sessions', view?.sessions().total, 'hypotheses', view?.hypotheses().total, 'wellSupported', view?.wellSupported().total, 'freshness', view?.freshness)
  const ai = toAiReadyInput(first.knowledge)
  console.log('ai input', { observed: ai.observed.length, interpreted: ai.interpreted.length, hypotheses: ai.hypotheses.length, missing: ai.missingInformation.length })
}

// The reasoning engine, with the configuration of this environment (no AI provider unless AI_* variables are set).
if (first.status === 'created') {
  const { createReasoningEngineFrom } = await import('../server/reasoning/index')
  const { loadReasoningConfig } = await import('../server/reasoning/config')
  const reasoning = createReasoningEngineFrom(loadReasoningConfig(process.env))
  const input = toAiReadyInput(first.knowledge)
  const overview = await reasoning.analyze(input)
  const open = await reasoning.analyze(input, { question: 'Tell me the story of what this wallet has been doing' })
  console.log('reasoning engine', reasoning.describe().provider ?? 'no provider')
  console.log(' overview:', overview.answer.status, overview.answer.origin, overview.answer.conclusions.map((c) => c.category).join(','), '| generative:', overview.meta.generative.status)
  console.log(' open question:', open.answer.origin, '| generative:', open.meta.generative.status, '-', open.meta.generative.detail)
}
