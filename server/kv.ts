/** A small key-value store (Upstash Redis or Vercel KV, same REST protocol). Without one, data lives only in memory. */
export interface KvEnv {
  UPSTASH_REDIS_REST_URL?: string
  UPSTASH_REDIS_REST_TOKEN?: string
  KV_REST_API_URL?: string
  KV_REST_API_TOKEN?: string
}

export interface Kv {
  url: string
  token: string
}

/** The first non-empty value. An empty variable (left blank on purpose or by a template) must not hide a filled one. */
function filled(...values: Array<string | undefined>): string | undefined {
  return values.map((v) => v?.trim()).find((v) => !!v)
}

export function kvOf(env: KvEnv): Kv | null {
  const url = filled(env.UPSTASH_REDIS_REST_URL, env.KV_REST_API_URL)
  const token = filled(env.UPSTASH_REDIS_REST_TOKEN, env.KV_REST_API_TOKEN)
  return url && token ? { url, token } : null
}

/** Which of the store variables the server sees (names only, never values), to find a setup problem. */
export function kvSeen(env: KvEnv): string[] {
  const names = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN'] as const
  return names.filter((n) => !!env[n]?.trim())
}

export async function kvCommand(db: Kv, args: string[]): Promise<unknown> {
  const res = await fetch(db.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${db.token}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  })
  if (!res.ok) throw new Error(`Store answered ${res.status}`)
  return ((await res.json()) as { result?: unknown }).result
}
