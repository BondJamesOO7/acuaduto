import { ApiError } from '@/services/api'
import type { Lang } from '@/lib/i18n'
import type { ReasoningResult } from '@/shared/intelligence/reasoning/types'

export type Message =
  | { id: number; role: 'user'; text: string; lang: Lang }
  | { id: number; role: 'assistant'; lang: Lang; question: string; status: 'pending' | 'done' | 'error'; result?: ReasoningResult; error?: string }

export interface AskArgs {
  question?: string
  kind: 'question' | 'explain'
  findingId?: string
}

export interface ConversationSnapshot {
  messages: Message[]
  focus: string | null
  clearedByWallet: boolean
  pending: boolean
}

/**
 * The state of one conversation, with no framework in it so its rules can be tested directly.
 *  - It belongs to ONE wallet (`setOwner`). Switching wallet clears it and invalidates every answer still on its way.
 *  - `clear()` ("new conversation") does the same: nothing from before is inherited, not even the finding being discussed.
 *  - One question runs at a time.
 *  - It lives in memory only. Nothing is saved.
 */
export class Conversation {
  private messages: Message[] = []
  private focus: string | null = null
  private clearedByWallet = false
  private owner = ''
  private epoch = 0
  private busy = false
  private counter = 0
  private snapshotCache: ConversationSnapshot
  private readonly listeners = new Set<() => void>()

  constructor(private readonly askFn: (owner: string, args: AskArgs) => Promise<ReasoningResult>) {
    this.snapshotCache = this.build()
  }

  private build(): ConversationSnapshot {
    return { messages: this.messages, focus: this.focus, clearedByWallet: this.clearedByWallet, pending: this.messages.some((m) => m.role === 'assistant' && m.status === 'pending') }
  }
  private emit(): void {
    this.snapshotCache = this.build()
    for (const l of this.listeners) l()
  }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  getSnapshot = (): ConversationSnapshot => this.snapshotCache

  /** Tells the conversation which wallet it is about. A different wallet starts an empty conversation. */
  setOwner(owner: string): void {
    if (owner === this.owner) return
    const first = this.owner === ''
    this.owner = owner
    this.epoch += 1
    this.busy = false
    const had = this.messages.length > 0
    this.messages = []
    this.focus = null
    this.clearedByWallet = !first && had
    this.emit()
  }

  clear(): void {
    this.epoch += 1
    this.busy = false
    this.messages = []
    this.focus = null
    this.clearedByWallet = false
    this.emit()
  }

  async send(text: string, lang: Lang, options: { kind?: 'question' | 'explain'; findingId?: string | null } = {}): Promise<void> {
    if (!this.owner || this.busy) return
    this.busy = true
    this.clearedByWallet = false
    const mine = this.epoch
    const owner = this.owner
    const userId = (this.counter += 1)
    const botId = (this.counter += 1)
    this.messages = [...this.messages, { id: userId, role: 'user', text, lang }, { id: botId, role: 'assistant', lang, question: text, status: 'pending' }]
    this.emit()
    const kind = options.kind ?? 'question'
    const update = (patch: Partial<Extract<Message, { role: 'assistant' }>>) => {
      this.messages = this.messages.map((m) => (m.id === botId && m.role === 'assistant' ? { ...m, ...patch } : m))
      this.emit()
    }
    const ask = (findingId: string | null | undefined) => this.askFn(owner, { question: kind === 'explain' ? undefined : text, kind, findingId: findingId ?? undefined })
    const focusUsed = options.findingId ?? this.focus
    try {
      let result: ReasoningResult
      try {
        result = await ask(focusUsed)
      } catch (error) {
        // The finding being discussed is no longer part of the analysis: ask again without it instead of failing the question.
        if (error instanceof ApiError && error.code === 'not_found' && kind !== 'explain' && focusUsed) result = await ask(null)
        else throw error
      }
      if (this.epoch !== mine) return
      this.focus = result.answer.conclusions.find((c) => c.references.length > 0)?.references[0] ?? null
      update({ status: 'done', result })
    } catch (error) {
      if (this.epoch !== mine) return
      update({ status: 'error', error: error instanceof ApiError && error.code ? error.code : 'unknown' })
    } finally {
      if (this.epoch === mine) this.busy = false
    }
  }
}
