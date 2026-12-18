import { useEffect, useSyncExternalStore } from 'react'
import { askAssistant } from '@/services/intelligence'
import type { Lang } from '@/lib/i18n'
import type { Address } from '@/shared/wallet'
import { AssistantSessions } from './sessions'

export type { Message } from './conversation'

/** The owner of a conversation: a network and an address. Another network or address is another owner. */
export const ownerOf = (chain: string, address: string): string => `${chain}:${address.toLowerCase()}`

let shared: AssistantSessions | null = null
/** One set of sessions for the page session: leaving the Assistant and coming back finds the conversations where they were. */
function sessionsStore(): AssistantSessions {
  shared ??= new AssistantSessions(async (o, args) => {
    const at = o.indexOf(':')
    return (await askAssistant({ chain: o.slice(0, at), address: o.slice(at + 1) as Address, ...args })).data.result
  })
  return shared
}

/** The conversations of the Assistant for the selected address and network, as a hook. The rules are in `AssistantSessions`. */
export function useAssistant(owner: string) {
  const sessions = sessionsStore()
  useEffect(() => {
    sessions.setOwner(owner)
  }, [sessions, owner])
  // Choosing "Assistant" again in the navigation returns to the suggestions without closing the conversation.
  useEffect(() => {
    const handler = (event: Event) => {
      if ((event as CustomEvent<string>).detail === '/assistant') sessions.showSuggestions()
    }
    window.addEventListener('meridian:reselect', handler)
    return () => window.removeEventListener('meridian:reselect', handler)
  }, [sessions])
  const snap = useSyncExternalStore(sessions.subscribe, sessions.getSnapshot, sessions.getSnapshot)
  return {
    ...snap,
    send: (text: string, lang: Lang, options?: { kind?: 'question' | 'explain'; findingId?: string | null }) => sessions.send(text, lang, options),
    showSuggestions: () => sessions.showSuggestions(),
    newConversation: () => sessions.newConversation(),
    resume: (id: number) => sessions.resume(id),
  }
}
