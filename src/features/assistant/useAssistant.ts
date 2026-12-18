import { useEffect, useState, useSyncExternalStore } from 'react'
import { askAssistant } from '@/services/intelligence'
import type { Lang } from '@/lib/i18n'
import type { Address } from '@/shared/wallet'
import { Conversation } from './conversation'

export type { Message } from './conversation'

/** The conversation of the Assistant for the connected wallet, as a hook. The rules are in `Conversation`. */
export function useAssistant(address: Address | undefined) {
  // The wallet to ask about is the one the conversation was told about when the question was sent, never a stale closure.
  const [conversation] = useState(() => new Conversation(async (owner, args) => (await askAssistant({ address: owner as Address, ...args })).data.result))
  const owner = address?.toLowerCase() ?? ''
  useEffect(() => {
    conversation.setOwner(owner)
  }, [conversation, owner])
  const snap = useSyncExternalStore(conversation.subscribe, conversation.getSnapshot, conversation.getSnapshot)
  return {
    ...snap,
    send: (text: string, lang: Lang, options?: { kind?: 'question' | 'explain'; findingId?: string | null }) => conversation.send(text, lang, options),
    clear: () => conversation.clear(),
  }
}
