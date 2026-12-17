import type { KnowledgeKey, KnowledgeRepository, Invalidation, PutOutcome, StorageDescriptor, WalletKnowledge } from './types.js'

/**
 * The repository used in this version: plain process memory. It is NOT persistence. Snapshots are lost when the server
 * instance restarts and are not shared between instances, so the engine treats everything in it as a cache that can be
 * rebuilt. It copies on the way in and out, so a caller can never change a stored snapshot by accident.
 */
export class InMemoryKnowledgeRepository implements KnowledgeRepository {
  readonly storage: StorageDescriptor = {
    class: 'cached',
    durable: false,
    shared: false,
    scope: 'process',
    note: 'Process memory of one server instance. Lost on restart, not shared between instances. No database is used.',
  }
  private readonly entries = new Map<KnowledgeKey, WalletKnowledge>()

  constructor(private readonly maxEntries = 200) {}

  get(key: KnowledgeKey): Promise<WalletKnowledge | null> {
    const found = this.entries.get(key)
    return Promise.resolve(found ? structuredClone(found) : null)
  }

  put(snapshot: WalletKnowledge, expectedRevision: number | null): Promise<PutOutcome> {
    const current = this.entries.get(snapshot.key)
    if ((current?.revision ?? null) !== expectedRevision) return Promise.resolve('conflict')
    this.entries.delete(snapshot.key)
    this.entries.set(snapshot.key, structuredClone(snapshot))
    // Bounded: the least recently written wallet goes first.
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value
      if (oldest === undefined) break
      this.entries.delete(oldest)
    }
    return Promise.resolve('stored')
  }

  markInvalid(key: KnowledgeKey, invalidation: Invalidation): Promise<boolean> {
    const current = this.entries.get(key)
    if (!current) return Promise.resolve(false)
    this.entries.set(key, { ...current, invalidated: invalidation })
    return Promise.resolve(true)
  }

  keys(): Promise<KnowledgeKey[]> {
    return Promise.resolve([...this.entries.keys()])
  }

  remove(key: KnowledgeKey): Promise<boolean> {
    return Promise.resolve(this.entries.delete(key))
  }
}
