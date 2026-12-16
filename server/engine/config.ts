/** Server configuration, read once from the environment. Nothing here is ever sent to the browser. */
export interface EngineConfig {
  /** Optional private RPC endpoint for Base Sepolia. Must be https. */
  rpcUrl: string | undefined
  blockscoutEnabled: boolean
  /** Optional key for the central Blockscout API. Without it the public instance is used. */
  blockscoutApiKey: string | undefined
  rateLimitPerMinute: number
  providerTimeoutMs: number
}

type Env = Record<string, string | undefined>

function httpsUrl(value: string | undefined): string | undefined {
  const text = value?.trim()
  if (!text) return undefined
  try {
    const url = new URL(text)
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : undefined
  } catch {
    return undefined
  }
}

function positiveInt(value: string | undefined, fallback: number, max: number): number {
  const n = value && /^\d{1,6}$/.test(value.trim()) ? Number(value) : NaN
  return Number.isInteger(n) && n > 0 && n <= max ? n : fallback
}

export function loadConfig(env: Env): EngineConfig {
  return {
    rpcUrl: httpsUrl(env.BASE_SEPOLIA_RPC_URL),
    blockscoutEnabled: (env.BLOCKSCOUT_ENABLED ?? 'true').trim().toLowerCase() !== 'false',
    blockscoutApiKey: env.BLOCKSCOUT_API_KEY?.trim() || undefined,
    rateLimitPerMinute: positiveInt(env.WALLET_RATE_LIMIT_PER_MINUTE, 60, 600),
    providerTimeoutMs: positiveInt(env.PROVIDER_TIMEOUT_MS, 8000, 20000),
  }
}
