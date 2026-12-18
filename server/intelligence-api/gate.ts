import { createHash, timingSafeEqual } from 'node:crypto'

export type GateReason = 'available' | 'not-configured' | 'disabled' | 'unauthorized'

export interface GateDecision {
  allowed: boolean
  reason: GateReason
}

const digest = (text: string) => createHash('sha256').update(text).digest()

/** What a person is told when generation is refused. Never says which condition of a secret failed. */
export const GATE_MESSAGES: Record<GateReason, string> = {
  available: 'Generative reasoning is available.',
  'not-configured': 'No AI provider is configured on this server.',
  disabled: 'Generative reasoning is turned off on this deployment.',
  unauthorized: 'Generative reasoning is not available to this request.',
}

/**
 * The server side guard in front of paid generation. Every condition is checked here, on the server, per request:
 * a provider exists, the operator turned generation on, a secret is configured and the request presents it. The comparison is
 * constant time. Nothing the browser sends can lower this bar.
 */
export function createGenerativeGate(options: { providerConfigured: boolean; enabled: boolean; token: string | undefined }) {
  return {
    decide(authorization: string | undefined): GateDecision {
      if (!options.providerConfigured) return { allowed: false, reason: 'not-configured' }
      if (!options.enabled) return { allowed: false, reason: 'disabled' }
      if (!options.token) return { allowed: false, reason: 'unauthorized' }
      const presented = /^Bearer\s+(\S{1,512})$/.exec(authorization ?? '')?.[1]
      if (!presented || !timingSafeEqual(digest(presented), digest(options.token))) return { allowed: false, reason: 'unauthorized' }
      return { allowed: true, reason: 'available' }
    },
  }
}

export type GenerativeGate = ReturnType<typeof createGenerativeGate>
