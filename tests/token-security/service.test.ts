import { describe, expect, it } from 'bun:test'
import { inspectEvmToken } from '../../server/token-security/evm.js'
import {
  createTokenSecurityService,
  type TokenSecurityServiceOptions,
} from '../../server/token-security/service.js'
import type {
  TokenSecurityNetwork,
  TokenSecurityRpc,
} from '../../server/token-security/types.js'

const BASE_CHAIN_ID = '0x2105'
const ETHEREUM_CHAIN_ID = '0x1'

const CONTRACT_A = '0x1234567890abcdef1234567890abcdef12345678'
const CONTRACT_B = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd'

function createRpc(
  network: TokenSecurityNetwork,
  options: {
    delayMs?: number
    onRequest?: () => void
    onRequestComplete?: () => void
    fail?: boolean
  } = {},
): TokenSecurityRpc {
  return {
    async request(method: string): Promise<unknown> {
      options.onRequest?.()

      const request = async (): Promise<unknown> => {
        if (options.delayMs) {
          await new Promise((resolve) => setTimeout(resolve, options.delayMs))
        }

        if (options.fail) {
          throw new Error('RPC unavailable')
        }

        if (method === 'eth_chainId') {
          return network === 'base' ? BASE_CHAIN_ID : ETHEREUM_CHAIN_ID
        }

        if (method === 'eth_getCode') {
          return '0x60006000'
        }

        if (method === 'eth_call') {
          return '0x'
        }

        throw new Error(`Unexpected RPC method: ${method}`)
      }

      return request().finally(() => {
        options.onRequestComplete?.()
      })
    },
  }
}

type TestServiceOptions = Omit<TokenSecurityServiceOptions, 'analyzerFor'> & {
  rpcFor: (network: TokenSecurityNetwork) => TokenSecurityRpc
}

/** The service with an EVM analyzer, as in runtime.ts, over a fake RPC. */
function createService({ rpcFor, ...options }: TestServiceOptions) {
  return createTokenSecurityService({
    ...options,
    analyzerFor: (network) => ({
      normalizeAssetId: (assetId) => assetId.toLowerCase(),
      isValidAssetId: (assetId) => /^0x[0-9a-f]{40}$/.test(assetId),
      inspect: (_network, assetId, now) =>
        inspectEvmToken(rpcFor(network), network, assetId, now),
    }),
  })
}

async function expectRejection(
  promise: Promise<unknown>,
  expectedMessage: string,
): Promise<void> {
  let caught: unknown

  try {
    await promise
  } catch (error) {
    caught = error
  }

  expect(caught).toBeInstanceOf(Error)
  expect(caught).toMatchObject({ message: expectedMessage })
}

describe('createTokenSecurityService', () => {
  it('deduplicates repeated addresses regardless of letter case', async () => {
    let rpcRequests = 0

    const service = createService({
      rpcFor: () =>
        createRpc('base', {
          onRequest: () => {
            rpcRequests += 1
          },
        }),
    })

    const result = await service.inspect({
      network: 'base',
      assets: [
        CONTRACT_A,
        CONTRACT_A.toUpperCase().replace('0X', '0x'),
      ],
    })

    expect(result.results).toHaveLength(1)
    expect(result.results[0].assetId).toBe(CONTRACT_A.toLowerCase())
    expect(rpcRequests).toBeGreaterThan(0)
  })

  it('reuses completed results from cache', async () => {
    let rpcRequests = 0

    const service = createService({
      rpcFor: () =>
        createRpc('base', {
          onRequest: () => {
            rpcRequests += 1
          },
        }),
    })

    const first = await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    const requestsAfterFirst = rpcRequests

    const second = await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    expect(rpcRequests).toBe(requestsAfterFirst)
    expect(second.results[0].security).toEqual(first.results[0].security)
  })

  it('deduplicates concurrent inspections of the same contract', async () => {
    let rpcRequests = 0

    const service = createService({
      rpcFor: () =>
        createRpc('base', {
          delayMs: 10,
          onRequest: () => {
            rpcRequests += 1
          },
        }),
    })

    const [first, second] = await Promise.all([
      service.inspect({ network: 'base', assets: [CONTRACT_A] }),
      service.inspect({ network: 'base', assets: [CONTRACT_A] }),
    ])

    expect(first.results[0].security).toEqual(second.results[0].security)
    expect(rpcRequests).toBe(5)
  })

  it('keeps cache entries isolated between Base and Ethereum', async () => {
    const networks: TokenSecurityNetwork[] = []

    const service = createService({
      rpcFor: (network) => {
        networks.push(network)
        return createRpc(network)
      },
    })

    await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    await service.inspect({
      network: 'ethereum',
      assets: [CONTRACT_A],
    })

    expect(networks).toEqual(['base', 'ethereum'])
  })

  it('expires cached results after the configured TTL', async () => {
    let currentTime = new Date('2026-12-24T12:00:00.000Z')
    let rpcCreations = 0

    const service = createService({
      now: () => currentTime,
      ttlMs: 1000,
      rpcFor: () => {
        rpcCreations += 1
        return createRpc('base')
      },
    })

    await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    currentTime = new Date('2026-12-24T12:00:00.500Z')

    await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    expect(rpcCreations).toBe(1)

    currentTime = new Date('2026-12-24T12:00:01.500Z')

    await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    expect(rpcCreations).toBe(2)
  })

  it('does not cache transient RPC failures', async () => {
    let rpcCreations = 0

    const service = createService({
      rpcFor: () => {
        rpcCreations += 1
        return createRpc('base', { fail: true })
      },
    })

    const first = await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    const second = await service.inspect({
      network: 'base',
      assets: [CONTRACT_A],
    })

    expect(first.results[0].security.status).toBe('inconclusive')
    expect(second.results[0].security.status).toBe('inconclusive')
    expect(rpcCreations).toBe(2)
  })

  it('rejects batches exceeding the configured contract limit', async () => {
    const service = createService({
      rpcFor: () => createRpc('base'),
      maxAssets: 1,
    })

    await expectRejection(
      service.inspect({
        network: 'base',
        assets: [CONTRACT_A, CONTRACT_B],
      }),
      'A maximum of 1 assets is allowed',
    )
  })

  it('rejects empty batches', async () => {
    const service = createService({
      rpcFor: () => createRpc('base'),
    })

    await expectRejection(
      service.inspect({
        network: 'base',
        assets: [],
      }),
      'At least one asset is required',
    )
  })

  it('does not create an RPC client for invalid addresses', async () => {
    let rpcCreations = 0

    const service = createService({
      rpcFor: () => {
        rpcCreations += 1
        return createRpc('base')
      },
    })

    const result = await service.inspect({
      network: 'base',
      assets: ['invalid-address'],
    })

    expect(rpcCreations).toBe(0)
    expect(result.results[0].security.status).toBe('inconclusive')
  })

  it('limits simultaneous inspections and their RPC requests', async () => {
    let activeRequests = 0
    let maximumActiveRequests = 0

    const service = createService({
      maxConcurrentInspections: 2,
      rpcFor: (network) =>
        createRpc(network, {
          delayMs: 20,
          onRequest: () => {
            activeRequests += 1
            maximumActiveRequests = Math.max(
              maximumActiveRequests,
              activeRequests,
            )
          },
          onRequestComplete: () => {
            activeRequests -= 1
          },
        }),
    })

    await service.inspect({
      network: 'base',
      assets: [
        CONTRACT_A,
        CONTRACT_B,
        '0x1111111111111111111111111111111111111111',
      ],
    })

    expect(maximumActiveRequests).toBeLessThanOrEqual(6)
    expect(activeRequests).toBe(0)
  })

  it('reports a network without an analyzer as not inspected', async () => {
    const service = createTokenSecurityService({ analyzerFor: () => null })

    const result = await service.inspect({
      network: 'solana',
      assets: ['any-asset'],
    })

    expect(result.results[0].security.status).toBe('inconclusive')
    expect(result.results[0].security.findings[0].code).toBe(
      'inspection_analyzer_unavailable',
    )
  })
})
