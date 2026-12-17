/**
 * AI configuration, read once from the server environment. Nothing here ever reaches the browser, and the key is never logged
 * or put in an error. With no provider configured (the default) the engine still works from its deterministic rules.
 *
 *   AI_PROVIDER      "none" (default) or "openai-compatible" (any service that speaks the OpenAI chat completions protocol)
 *   AI_BASE_URL      https URL of the service, for example the base of its /v1 path. No credentials inside the URL.
 *   AI_MODEL         the model name the service expects
 *   AI_API_KEY       the key. Without it the provider is treated as not configured.
 *   AI_TIMEOUT_MS            one call, default 15000, at most 25000
 *   AI_MAX_OUTPUT_TOKENS     default 800
 *   AI_MAX_INPUT_TOKENS      estimated size of one prompt, default 6000
 *   AI_MAX_CALLS_PER_HOUR    all wallets, per server instance, default 60
 *   AI_MAX_CALLS_PER_WALLET_PER_HOUR   default 10
 *   AI_MAX_TOKENS_PER_DAY    estimated or reported tokens, per server instance, default 200000
 *   AI_CACHE_TTL_SECONDS     how long an analysis is reused while the context stays equal, default 1800
 */
type Env = Record<string, string | undefined>

export type ProviderConfig =
  | { kind: 'none'; reason: string }
  | { kind: 'openai-compatible'; baseUrl: string; host: string; model: string; apiKey: string }

export interface ReasoningConfig {
  provider: ProviderConfig
  timeoutMs: number
  maxOutputTokens: number
  maxInputTokens: number
  maxFindings: number
  maxEvidence: number
  budget: { callsPerHour: number; callsPerWalletPerHour: number; tokensPerDay: number }
  cacheTtlMs: number
  /** How long a failed call (timeout, invalid answer, exhausted budget) is remembered so it is not repeated at once. */
  failureTtlMs: number
}

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  const n = value && /^\d{1,9}$/.test(value.trim()) ? Number(value) : NaN
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback
}

/** A public DNS name only: no IP literal, no localhost, no internal or local suffix. The URL comes from the operator, not a request. */
export function isPublicHostname(host: string): boolean {
  const h = host.toLowerCase()
  if (!h.includes('.') || h.includes(':') || h.startsWith('[')) return false
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return false
  return !(h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home.arpa'))
}

function providerFrom(env: Env): ProviderConfig {
  const kind = (env.AI_PROVIDER ?? 'none').trim().toLowerCase()
  if (kind === '' || kind === 'none') return { kind: 'none', reason: 'No AI provider is configured (AI_PROVIDER is not set).' }
  if (kind !== 'openai-compatible') return { kind: 'none', reason: 'AI_PROVIDER names a provider this version does not have.' }
  const missing = (['AI_BASE_URL', 'AI_MODEL', 'AI_API_KEY'] as const).filter((name) => !env[name]?.trim())
  if (missing.length) return { kind: 'none', reason: `The AI provider is incomplete: ${missing.join(', ')} not set.` }
  let url: URL
  try {
    url = new URL((env.AI_BASE_URL ?? '').trim())
  } catch {
    return { kind: 'none', reason: 'AI_BASE_URL is not a valid URL.' }
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !isPublicHostname(url.hostname)) {
    return { kind: 'none', reason: 'AI_BASE_URL must be an https URL to a public host name, with no credentials and no port.' }
  }
  const model = (env.AI_MODEL ?? '').trim()
  if (!/^[A-Za-z0-9._:/-]{1,100}$/.test(model)) return { kind: 'none', reason: 'AI_MODEL has characters this version does not accept.' }
  return { kind: 'openai-compatible', baseUrl: url.toString(), host: url.hostname, model, apiKey: (env.AI_API_KEY ?? '').trim() }
}

export function loadReasoningConfig(env: Env): ReasoningConfig {
  return {
    provider: providerFrom(env),
    timeoutMs: int(env.AI_TIMEOUT_MS, 15_000, 1000, 25_000),
    maxOutputTokens: int(env.AI_MAX_OUTPUT_TOKENS, 800, 100, 4000),
    maxInputTokens: int(env.AI_MAX_INPUT_TOKENS, 6000, 500, 32_000),
    maxFindings: 40,
    maxEvidence: 60,
    budget: {
      callsPerHour: int(env.AI_MAX_CALLS_PER_HOUR, 60, 1, 10_000),
      callsPerWalletPerHour: int(env.AI_MAX_CALLS_PER_WALLET_PER_HOUR, 10, 1, 1000),
      tokensPerDay: int(env.AI_MAX_TOKENS_PER_DAY, 200_000, 1000, 100_000_000),
    },
    cacheTtlMs: int(env.AI_CACHE_TTL_SECONDS, 1800, 1, 86_400) * 1000,
    failureTtlMs: 15_000,
  }
}
