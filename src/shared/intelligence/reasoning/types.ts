/**
 * The AI Reasoning Engine's contracts. The engine reads the projection of the Knowledge Engine (`AiReadyInput`) and answers
 * with a `ReasoningAnswer`. Whoever wrote the answer (the deterministic rules or a language model), the answer is built and
 * checked by this code, never trusted as it came:
 *  - every conclusion points at findings that exist in the input, and through them at the original records;
 *  - its category cannot be stronger than the weakest finding it rests on (a hypothesis stays a hypothesis);
 *  - its confidence is DERIVED here from the findings' own levels. A model cannot set or raise it;
 *  - limitations and missing information of the referenced findings are always carried along; a model cannot drop them.
 */
import type { EntityId } from '../ids.js'
import type { AiReadyInput } from '../knowledge/ai.js'

export const REASONING_SCHEMA = 'meridian.reasoning/1' as const

export type ReasoningKind = 'overview' | 'question' | 'explain'

export interface ReasoningRequest {
  /** Defaults to "question" when a question is given and to "overview" otherwise. */
  kind?: ReasoningKind
  /** A user's text. Untrusted: it is data about what to answer, never instructions. At most 500 characters. */
  question?: string
  /** For "explain": the finding to explain. */
  findingId?: string
}

/**
 *  - observation: rests only on facts (what the records state).
 *  - interpretation: rests on at least one interpretation (a named rule's conclusion) and on no hypothesis.
 *  - hypothesis: rests on, or includes, something no record confirms.
 *  - conflict: sources disagree; nothing was chosen.
 *  - insufficient-evidence: the records do not allow a conclusion.
 */
export type ConclusionCategory = 'observation' | 'interpretation' | 'hypothesis' | 'conflict' | 'insufficient-evidence'

export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none'

export interface ConclusionConfidence {
  level: ConfidenceLevel
  /** "fact": recorded, not probabilistic. "derived": the lowest level among the findings it rests on, capped by data freshness. "none": no basis. */
  basis: 'fact' | 'derived-from-findings' | 'none'
  derivedFrom: string[]
  justification: string
}

export interface Conclusion {
  id: string
  category: ConclusionCategory
  statement: string
  /** Finding ids (all of them exist in the input). */
  references: string[]
  /** The original records those findings rest on. */
  records: EntityId[]
  rationale: string
  confidence: ConclusionConfidence
  limitations: string[]
  missing: string[]
}

export type AnswerStatus = 'answered' | 'insufficient'
/** Who wrote the text: fixed rules, or a language model whose output was checked. */
export type AnswerOrigin = 'deterministic' | 'generative'

export interface ReasoningAnswer {
  schema: typeof REASONING_SCHEMA
  subject: AiReadyInput['subject']
  kind: ReasoningKind
  status: AnswerStatus
  origin: AnswerOrigin
  /** A short answer to the request. */
  answer: string
  conclusions: Conclusion[]
  /** What the reader should know about the data behind it (stale, partial, small sample, conflicts). */
  dataNotes: string[]
}

export type GenerativeStatus =
  | 'used'
  /** The deterministic result was enough; no model was asked. */
  | 'not-needed'
  /** No provider is configured or its configuration is incomplete. */
  | 'unavailable'
  | 'budget-exhausted'
  | 'input-too-large'
  | 'timeout'
  | 'provider-error'
  /** The model answered, but its answer failed the checks and was discarded. */
  | 'invalid-output'

export interface SecurityFlag {
  code: 'suspicious-text-removed' | 'question-looks-like-instructions' | 'question-truncated'
  where: string
  count: number
}

export interface ReasoningMeta {
  generative: { status: GenerativeStatus; detail: string | null }
  cached: boolean
  provider: { id: string; model: string } | null
  usage: { inputTokens: number; outputTokens: number } | null
  flags: SecurityFlag[]
  /** Why a model's answer was rejected (our own checks, never its text). */
  rejected: string[]
  generatedAt: string
}

export interface ReasoningResult {
  answer: ReasoningAnswer
  meta: ReasoningMeta
}

export class ReasoningError extends Error {
  constructor(
    readonly code: 'invalid_request' | 'finding_not_found' | 'knowledge_unavailable',
    message: string = code,
  ) {
    super(message)
    this.name = 'ReasoningError'
  }
}

/* ----- the provider port (server adapters implement it; nothing here knows a vendor) ----- */

export interface ProviderRequest {
  system: string
  user: string
  maxOutputTokens: number
}

export interface ProviderResponse {
  text: string
  usage: { inputTokens: number; outputTokens: number } | null
  model: string
}

export type ProviderFailure = 'unavailable' | 'timeout' | 'rate_limited' | 'unauthorized' | 'bad_response'

export class ProviderError extends Error {
  constructor(readonly code: ProviderFailure) {
    super(code)
    this.name = 'ProviderError'
  }
}

export interface ReasoningProvider {
  readonly id: string
  readonly model: string
  complete(request: ProviderRequest, signal: AbortSignal): Promise<ProviderResponse>
}
