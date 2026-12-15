import type { AssistantProvider } from '../types'

/** The provider used until an engine is chosen and approved. It answers that the assistant is not set up. */
export const noneProvider: AssistantProvider = {
  id: 'none',
  available: false,
  ask() {
    return Promise.resolve({ content: '', sources: [] })
  },
}
