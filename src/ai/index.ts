import { api } from '@/services/api'
import { noneProvider } from './providers/none'
import { remoteProvider } from './providers/remote'
import type { AssistantProvider } from './types'

export type { AssistantContext, AssistantMessage, AssistantProvider, AssistantReply, AssistantRequest } from './types'

interface AssistantStatus {
  available: boolean
}

/** Asks the server whether an assistant is configured, and returns the matching provider. */
export async function loadAssistantProvider(): Promise<AssistantProvider> {
  try {
    const status = await api<AssistantStatus>('assistant')
    return status.available ? remoteProvider : noneProvider
  } catch {
    return noneProvider
  }
}
