type Env = Record<string, string | undefined>

export interface ApiConfig {
  readPerMinute: number
  askPerMinute: number
  /** Whether the operator allows generative reasoning at all. Off unless "true". */
  generativeEnabled: boolean
  /** The secret a request must present (Authorization: Bearer) for generative reasoning. Never sent to the browser. */
  accessToken: string | undefined
}

function int(value: string | undefined, fallback: number, max: number): number {
  const n = value && /^\d{1,5}$/.test(value.trim()) ? Number(value) : NaN
  return Number.isInteger(n) && n > 0 && n <= max ? n : fallback
}

/**
 * Generative reasoning costs money per question and there is no sign-in yet, so it is OFF by default and needs three things on
 * the server together: a configured provider, `AI_GENERATIVE_ENABLED=true`, and a secret `AI_ACCESS_TOKEN` (at least 32 characters)
 * that the request presents. The secret cannot live in the browser, so a public visitor can never switch generation on.
 */
export function loadApiConfig(env: Env): ApiConfig {
  const token = env.AI_ACCESS_TOKEN?.trim()
  return {
    readPerMinute: int(env.INTELLIGENCE_RATE_LIMIT_PER_MINUTE, 60, 600),
    askPerMinute: int(env.ASK_RATE_LIMIT_PER_MINUTE, 12, 120),
    generativeEnabled: (env.AI_GENERATIVE_ENABLED ?? '').trim().toLowerCase() === 'true',
    accessToken: token && token.length >= 32 ? token : undefined,
  }
}
