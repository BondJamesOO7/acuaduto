import { parseEntityId } from '../ids.js'
import { levelFrom } from './confidence.js'
import { INTERPRETATION_SCHEMA } from './types.js'
import type { Criterion, InterpretationResult } from './types.js'

type Check = { ok: true; value: InterpretationResult } | { ok: false; errors: string[] }

const EPISTEMIC = new Set(['fact', 'interpretation', 'hypothesis'])
const CATEGORY = new Set(['classification', 'session', 'pattern', 'anomaly', 'observation'])
const WEIGHT = new Set(['required', 'supporting', 'unverifiable'])
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * The runtime boundary for an interpretation: used before it is stored or handed to another engine. Beyond the shape it checks
 * the rules of the model: a fact has no confidence, an interpretation and a hypothesis always have one, a hypothesis is never
 * "high", and a stated level is the one its criteria really give. It does not trust the producer.
 */
export function validateInterpretationResult(input: unknown): Check {
  const errors: string[] = []
  const bad = (m: string) => errors.push(m)
  if (!isObj(input)) return { ok: false, errors: ['not an object'] }
  if (input.schema !== INTERPRETATION_SCHEMA) bad('schema mismatch')
  if (!isObj(input.context) || !parseEntityId(input.context.chain) || parseEntityId(input.context.wallet)?.type !== 'address') bad('context ids invalid')
  const evidence = isObj(input.evidence) ? input.evidence : (bad('evidence must be an object'), {})
  if (!Array.isArray(input.findings)) {
    bad('findings must be an array')
    return { ok: false, errors }
  }
  const ids = new Set<string>()
  for (const raw of input.findings as unknown[]) {
    if (!isObj(raw)) {
      bad('finding is not an object')
      continue
    }
    const id = typeof raw.id === 'string' ? raw.id : ''
    const at = `finding ${id || '?'}`
    if (!id) bad('finding without id')
    if (ids.has(id)) bad(`${at}: duplicate id`)
    ids.add(id)
    if (typeof raw.epistemic !== 'string' || !EPISTEMIC.has(raw.epistemic)) bad(`${at}: epistemic invalid`)
    if (typeof raw.category !== 'string' || !CATEGORY.has(raw.category)) bad(`${at}: category invalid`)
    if (!isObj(raw.rule) || typeof raw.rule.id !== 'string' || typeof raw.rule.version !== 'number') bad(`${at}: rule missing`)
    if (!parseEntityId(raw.chain) || parseEntityId(raw.wallet)?.type !== 'address') bad(`${at}: chain or wallet id invalid`)
    for (const key of ['entities', 'records', 'evidence', 'limitations', 'missing'] as const) if (!Array.isArray(raw[key])) bad(`${at}: ${key} must be an array`)
    if (!isObj(raw.attributes)) bad(`${at}: attributes must be an object`)
    else for (const [k, v] of Object.entries(raw.attributes)) if (!(v === null || ['string', 'number', 'boolean'].includes(typeof v))) bad(`${at}: attribute ${k} is not a plain value`)
    if (Array.isArray(raw.records)) for (const r of raw.records as unknown[]) if (typeof r !== 'string' || !parseEntityId(r) || !evidence[r]) bad(`${at}: record ${String(r)} has no evidence snapshot`)
    const conf = raw.confidence
    if (raw.epistemic === 'fact' && conf !== null) bad(`${at}: a fact carries no confidence`)
    if ((raw.epistemic === 'interpretation' || raw.epistemic === 'hypothesis') && !isObj(conf)) bad(`${at}: needs a confidence`)
    if (isObj(conf)) {
      const criteria = Array.isArray(conf.criteria) ? (conf.criteria as unknown[]) : []
      if (!criteria.length || !criteria.every((c) => isObj(c) && typeof c.id === 'string' && typeof c.met === 'boolean' && typeof c.weight === 'string' && WEIGHT.has(c.weight))) bad(`${at}: criteria invalid`)
      else {
        const recomputed = levelFrom(criteria as Criterion[], raw.epistemic === 'hypothesis' ? 'low' : 'high')
        if (recomputed !== conf.level) bad(`${at}: level "${String(conf.level)}" does not follow from its criteria`)
      }
      if (raw.epistemic === 'hypothesis' && conf.level === 'high') bad(`${at}: a hypothesis cannot be high`)
    }
    if (raw.category === 'session' && (!Array.isArray(raw.members) || !Array.isArray(raw.links) || (raw.links as unknown[]).length === 0)) bad(`${at}: a session needs members and the links between them`)
  }
  return errors.length ? { ok: false, errors } : { ok: true, value: input as unknown as InterpretationResult }
}
