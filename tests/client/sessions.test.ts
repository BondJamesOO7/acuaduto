import { describe, expect, test } from 'bun:test'
import { ApiError } from '../../src/services/api'
import { AssistantSessions } from '../../src/features/assistant/sessions'
import type { ReasoningResult } from '../../src/shared/intelligence/reasoning/types'
import { ownerOf } from '../../src/features/assistant/useAssistant'

const answer = (refs: string[] = []): ReasoningResult => ({ answer: { conclusions: [{ references: refs }] }, meta: {} }) as unknown as ReasoningResult
const instant = () => new AssistantSessions(() => Promise.resolve(answer()))
const deferred = () => {
  let resolve!: (r: ReasoningResult) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<ReasoningResult>((a, b) => ((resolve = a), (reject = b)))
  return { promise, resolve, reject }
}
const titles = (s: AssistantSessions) => s.getSnapshot().items.map((i) => i.title)

describe('the Assistant: suggestions, conversations and coming back', () => {
  test('it opens on the suggestions with no conversation', () => {
    const s = instant()
    s.setOwner('base-sepolia:0xaaa')
    expect(s.getSnapshot()).toMatchObject({ view: 'suggestions', activeId: null, items: [], active: null })
  })

  test('acceptance path: ask from a suggestion, go back, ask another, return to the first with every message', async () => {
    const s = instant()
    s.setOwner('base-sepolia:0xaaa')
    await s.send('What happened recently?', 'en')
    expect(s.getSnapshot()).toMatchObject({ view: 'chat' })
    expect(s.getSnapshot().active?.messages).toHaveLength(2)
    const first = s.getSnapshot().activeId

    s.showSuggestions()
    expect(s.getSnapshot().view).toBe('suggestions')
    expect(s.getSnapshot().items[0]).toMatchObject({ id: first, messages: 2 }) // nothing was cleared

    await s.send('Are there any sessions?', 'en') // from the suggestions: a NEW conversation
    expect(s.getSnapshot().activeId).not.toBe(first)
    expect(titles(s)).toEqual(['What happened recently?', 'Are there any sessions?'])

    s.resume(first as number)
    expect(s.getSnapshot()).toMatchObject({ view: 'chat', activeId: first })
    expect(s.getSnapshot().active?.messages).toHaveLength(2)
    expect(s.getSnapshot().items[1].messages).toBe(2) // the second one is intact too
  })

  test('"back to the suggestions" keeps the conversation and does not clear anything; asking in the chat continues it', async () => {
    const s = instant()
    s.setOwner('base-sepolia:0xaaa')
    await s.send('one', 'en')
    await s.send('two', 'en') // in the chat: same conversation
    expect(s.getSnapshot().items).toHaveLength(1)
    expect(s.getSnapshot().active?.messages).toHaveLength(4)
    s.showSuggestions()
    s.showSuggestions() // repeating changes nothing
    expect(s.getSnapshot().items).toHaveLength(1)
    expect(s.getSnapshot().items[0].messages).toBe(4)
  })

  test('"new conversation" is different: an empty context, the old one still listed; repeating it makes no duplicates', async () => {
    const s = instant()
    s.setOwner('base-sepolia:0xaaa')
    await s.send('old question', 'en')
    const old = s.getSnapshot().activeId
    s.newConversation()
    s.newConversation()
    s.newConversation()
    const snap = s.getSnapshot()
    expect(snap.view).toBe('chat')
    expect(snap.active?.messages).toEqual([])
    expect(snap.activeId).not.toBe(old)
    expect(snap.items).toHaveLength(2) // the old one and ONE empty
    expect(snap.active?.focus).toBeNull() // nothing inherited
    s.resume(old as number)
    expect(s.getSnapshot().active?.messages).toHaveLength(2)
  })

  test('a repeated click on a suggestion does not start duplicate conversations or ask twice', async () => {
    const d = deferred()
    let asked = 0
    const s = new AssistantSessions(() => ((asked += 1), d.promise))
    s.setOwner('base-sepolia:0xaaa')
    const a = s.send('What happened recently?', 'en')
    const b = s.send('What happened recently?', 'en')
    const c = s.send('What happened recently?', 'en')
    d.resolve(answer())
    await Promise.all([a, b, c])
    expect(asked).toBe(1)
    expect(s.getSnapshot().items).toHaveLength(1)
    expect(s.getSnapshot().active?.messages).toHaveLength(2)
  })

  test('an answer that arrives while you are on the suggestions lands in its own conversation', async () => {
    const d = deferred()
    const s = new AssistantSessions(() => d.promise)
    s.setOwner('base-sepolia:0xaaa')
    const sending = s.send('slow question', 'en')
    expect(s.getSnapshot().active?.pending).toBe(true)
    s.showSuggestions()
    expect(s.getSnapshot().items[0].pending).toBe(true)
    d.resolve(answer())
    await sending
    s.resume(s.getSnapshot().items[0].id)
    expect(s.getSnapshot().active?.messages[1]).toMatchObject({ status: 'done' })
  })

  test('loading and failure belong to the conversation they happened in, and can be asked again', async () => {
    let n = 0
    const s = new AssistantSessions(() => (++n === 1 ? Promise.reject(new ApiError('x', 502, 'knowledge_unavailable')) : Promise.resolve(answer())))
    s.setOwner('base-sepolia:0xaaa')
    await s.send('q', 'en')
    expect(s.getSnapshot().active?.messages[1]).toMatchObject({ status: 'error', error: 'knowledge_unavailable' })
    await s.send('q', 'en')
    expect(s.getSnapshot().active?.messages[3]).toMatchObject({ status: 'done' })
  })
})

describe('the Assistant never mixes addresses or networks', () => {
  test('another address or network discards every conversation and drops answers still on their way', async () => {
    const d = deferred()
    const s = new AssistantSessions(() => d.promise)
    s.setOwner(ownerOf('base-sepolia', '0xAAA'))
    const sending = s.send('question for A', 'en')
    s.setOwner(ownerOf('ethereum-sepolia', '0xAAA')) // same address, another network
    d.resolve(answer())
    await sending
    expect(s.getSnapshot()).toMatchObject({ view: 'suggestions', activeId: null, items: [], active: null, clearedByOwner: true })
  })

  test('the owner is the network and the address together, case-insensitive on the address', () => {
    expect(ownerOf('base-sepolia', '0xAbC')).toBe('base-sepolia:0xabc')
    expect(ownerOf('base-sepolia', '0xabc')).not.toBe(ownerOf('ethereum-sepolia', '0xabc'))
  })

  test('questions go out under the owner they were asked for', async () => {
    const seen: string[] = []
    const s = new AssistantSessions((owner) => (seen.push(owner), Promise.resolve(answer())))
    s.setOwner('base-sepolia:0xaaa')
    await s.send('q', 'en')
    s.setOwner('ethereum-sepolia:0xbbb')
    await s.send('q', 'en')
    expect(seen).toEqual(['base-sepolia:0xaaa', 'ethereum-sepolia:0xbbb'])
  })

  test('nothing is sent without an owner', async () => {
    let asked = 0
    const s = new AssistantSessions(() => ((asked += 1), Promise.resolve(answer())))
    await s.send('q', 'en')
    s.newConversation()
    expect(asked).toBe(0)
    expect(s.getSnapshot().items).toEqual([])
  })
})
