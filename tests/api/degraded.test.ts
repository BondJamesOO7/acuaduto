import { describe, expect, test } from 'bun:test'
import { createKnowledgeService } from '../../server/intelligence/knowledge'
import { EngineError } from '../../server/engine/errors'
import { createKnowledgeEngine } from '../../src/shared/intelligence/knowledge/engine'
import { InMemoryKnowledgeRepository } from '../../src/shared/intelligence/knowledge/repository'
import { NOW } from '../fixtures/interp'
import { WALLET, makeLayer } from '../fixtures/layer'

const down = () => Promise.reject(new EngineError('provider_unavailable'))

describe('[fixture] an unreadable source never turns into "no activity"', () => {
  test('nothing held and the activity cannot be read: no knowledge is made, and the reason is reported', async () => {
    const { layer } = makeLayer({ listTransactions: down, listTokenTransfers: down }, { now: NOW })
    const engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: NOW })
    const service = createKnowledgeService({ layer, engine })
    const out = await service.get({ chain: 'base-sepolia', address: WALLET })
    expect(out).toMatchObject({ view: null, ingest: null, degraded: 'activity-unavailable' })
  })

  test('knowledge already held is kept untouched when a later reading of the activity fails', async () => {
    const repository = new InMemoryKnowledgeRepository()
    const engine = createKnowledgeEngine({ repository, now: NOW })
    const healthy = createKnowledgeService({ layer: makeLayer({}, { now: NOW }).layer, engine })
    const first = await healthy.get({ chain: 'base-sepolia', address: WALLET })
    expect(first.view?.knowledge.revision).toBe(1)
    const before = JSON.stringify(first.view?.knowledge)

    // Another instance whose sources are down, over the same stored knowledge.
    const broken = createKnowledgeService({ layer: makeLayer({ listTransactions: down, listTokenTransfers: down }, { now: NOW }).layer, engine })
    const out = await broken.get({ chain: 'base-sepolia', address: WALLET, refresh: true })
    expect(out.degraded).toBe('activity-unavailable')
    expect(out.ingest).toBeNull()
    expect(out.view?.knowledge.revision).toBe(1)
    expect(JSON.stringify(out.view?.knowledge)).toBe(before)
  })

  test('a failing balance or token list does not stop the analysis: the activity is what it is built from', async () => {
    const { layer } = makeLayer({ listTokens: down }, { now: NOW, balance: down })
    const engine = createKnowledgeEngine({ repository: new InMemoryKnowledgeRepository(), now: NOW })
    const out = await createKnowledgeService({ layer, engine }).get({ chain: 'base-sepolia', address: WALLET })
    expect(out.degraded).toBeUndefined()
    expect(out.view?.knowledge.revision).toBe(1)
    expect(out.view?.knowledge.gaps.some((g) => g.code === 'section-unavailable')).toBe(true)
  })
})
