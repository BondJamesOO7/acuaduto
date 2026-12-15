import { api } from '@/services/api'
import type { AssistantProvider, AssistantReply, AssistantRequest } from '../types'

/** Talks to the server function that holds the key and the provider choice. The browser never sees either. */
export const remoteProvider: AssistantProvider = {
  id: 'remote',
  available: true,
  ask(request: AssistantRequest): Promise<AssistantReply> {
    return api<AssistantReply>('assistant', { method: 'POST', body: JSON.stringify(request) })
  },
}
