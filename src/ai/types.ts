import type { FollowedWallet, Project } from '@/data/types'

/**
 * The contract of the AI assistant. The interface is fixed here and the engine behind it is chosen later, so the screens
 * never depend on one vendor.
 *
 * Safety rules for any provider that is added:
 * - It runs on the server (api/assistant). A key never reaches the browser.
 * - It only receives what the context below contains: data the user chose to follow, never a key or a seed phrase.
 * - It explains and suggests. It never signs, sends or approves anything.
 * - Answers that rest on chain or market data cite where the data came from.
 */
export interface AssistantMessage {
  role: 'user' | 'assistant'
  content: string
}

/** What the assistant is allowed to know about the user, built by the client before each question. */
export interface AssistantContext {
  locale: string
  wallets: Pick<FollowedWallet, 'address' | 'label' | 'chainKey'>[]
  projects: Pick<Project, 'name' | 'notes' | 'tags'>[]
}

export interface AssistantSource {
  label: string
  url?: string
}

export interface AssistantReply {
  content: string
  sources: AssistantSource[]
}

export interface AssistantRequest {
  messages: AssistantMessage[]
  context: AssistantContext
}

export interface AssistantProvider {
  id: string
  /** False when nothing is configured, so the screen can say so instead of failing. */
  available: boolean
  ask(request: AssistantRequest): Promise<AssistantReply>
}
