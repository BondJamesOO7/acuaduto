import { Conversation, type AskArgs, type ConversationSnapshot } from './conversation'
import type { Lang } from '@/lib/i18n'
import type { ReasoningResult } from '@/shared/intelligence/reasoning/types'

export type AssistantView = 'suggestions' | 'chat'

export interface SessionItem {
  id: number
  /** The first question, cut short. Empty for a conversation with no question yet. */
  title: string
  messages: number
  pending: boolean
}

export interface SessionsSnapshot {
  view: AssistantView
  activeId: number | null
  items: SessionItem[]
  active: ConversationSnapshot | null
  clearedByOwner: boolean
}

const EMPTY: ConversationSnapshot = { messages: [], focus: null, clearedByWallet: false, pending: false }

/**
 * The conversations of one session of the Assistant, for ONE wallet on ONE network (the "owner").
 *  - "Back to the suggestions" only changes what is shown. Nothing is closed or cleared, and the conversation can be resumed.
 *  - "New conversation" starts an empty one. The earlier ones stay in the list for this session. Repeating it while the current
 *    one is still empty does not make another.
 *  - Choosing a suggestion starts a conversation (or uses the empty one), so a repeated click does not make duplicates.
 *  - A different owner discards everything and every answer still on its way (the epoch of each conversation), so nothing of the
 *    previous wallet or network is ever shown or answered under the new one.
 *  - Memory only. Nothing is saved: a reload clears it.
 */
export class AssistantSessions {
  private owner = ''
  private conversations = new Map<number, { conversation: Conversation; unsubscribe: () => void }>()
  private order: number[] = []
  private activeId: number | null = null
  private view: AssistantView = 'suggestions'
  private clearedByOwner = false
  private nextId = 0
  private cache: SessionsSnapshot
  private readonly listeners = new Set<() => void>()

  constructor(private readonly askFn: (owner: string, args: AskArgs) => Promise<ReasoningResult>) {
    this.cache = this.build()
  }

  private build(): SessionsSnapshot {
    const items = this.order.map((id) => {
      const snap = this.conversations.get(id)?.conversation.getSnapshot() ?? EMPTY
      const first = snap.messages.find((m) => m.role === 'user')
      return { id, title: first && first.role === 'user' ? first.text.slice(0, 80) : '', messages: snap.messages.length, pending: snap.pending }
    })
    const active = this.activeId === null ? null : (this.conversations.get(this.activeId)?.conversation.getSnapshot() ?? null)
    return { view: this.view, activeId: this.activeId, items, active, clearedByOwner: this.clearedByOwner }
  }
  private emit(): void {
    this.cache = this.build()
    for (const l of this.listeners) l()
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getSnapshot = (): SessionsSnapshot => this.cache

  /** Tells the sessions which wallet and network they are about. Another owner starts from nothing. */
  setOwner(owner: string): void {
    if (owner === this.owner) return
    const first = this.owner === ''
    const had = this.order.length > 0
    for (const { conversation, unsubscribe } of this.conversations.values()) {
      conversation.setOwner('') // invalidates every answer still on its way
      unsubscribe()
    }
    this.conversations.clear()
    this.order = []
    this.activeId = null
    this.view = 'suggestions'
    this.owner = owner
    this.clearedByOwner = !first && had
    this.emit()
  }

  private create(): number {
    const id = (this.nextId += 1)
    const conversation = new Conversation(this.askFn)
    conversation.setOwner(this.owner)
    const unsubscribe = conversation.subscribe(() => this.emit())
    this.conversations.set(id, { conversation, unsubscribe })
    this.order.push(id)
    return id
  }
  private isEmpty(id: number | null): boolean {
    return id !== null && (this.conversations.get(id)?.conversation.getSnapshot().messages.length ?? 1) === 0
  }

  /** Shows the suggestions again. The conversation in use is kept and can be resumed. */
  showSuggestions(): void {
    if (this.view === 'suggestions') return
    this.view = 'suggestions'
    this.emit()
  }

  /** An empty conversation, ready for a first question. The earlier ones are kept. */
  newConversation(): void {
    if (!this.owner) return
    if (!this.isEmpty(this.activeId)) this.activeId = this.create()
    this.view = 'chat'
    this.clearedByOwner = false
    this.emit()
  }

  resume(id: number): void {
    if (!this.conversations.has(id)) return
    this.activeId = id
    this.view = 'chat'
    this.emit()
  }

  /**
   * Sends a question. From the suggestions it begins a NEW conversation (or fills the empty one), so a conversation that was set
   * aside is never extended by accident. From the chat it continues the active one.
   */
  async send(text: string, lang: Lang, options: { kind?: 'question' | 'explain'; findingId?: string | null } = {}): Promise<void> {
    if (!this.owner) return
    if (this.view === 'suggestions' || this.activeId === null) {
      if (!this.isEmpty(this.activeId)) this.activeId = this.create()
      this.view = 'chat'
    }
    const conversation = this.conversations.get(this.activeId as number)?.conversation
    this.clearedByOwner = false
    this.emit()
    await conversation?.send(text, lang, options)
  }
}
