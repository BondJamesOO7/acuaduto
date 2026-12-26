import { describe, expect, it } from 'bun:test'
import { inspectEvmToken } from '../../server/token-security/evm.js'
import type { TokenSecurityRpc } from '../../server/token-security/types.js'

const BASE_CHAIN_ID = '0x2105'
const ETHEREUM_CHAIN_ID = '0x1'
const CONTRACT = '0x1234567890abcdef1234567890abcdef12345678'

const SELECTORS = {
  name: '0x06fdde03',
  symbol: '0x95d89b41',
  decimals: '0x313ce567',
}

function word(value: bigint): string {
  return value.toString(16).padStart(64, '0')
}

function encodeUint(value: bigint): string {
  return `0x${word(value)}`
}

function encodeString(value: string): string {
  const bytes = new TextEncoder().encode(value)
  const hex = Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64, '0')

  return `0x${word(32n)}${word(BigInt(bytes.length))}${padded}`
}

function throwRpcError(error: unknown): never {
  throw error instanceof Error ? error : new Error(String(error))
}

function createRpc(
  responses: Record<string, unknown> = {},
): TokenSecurityRpc {
  return {
    request(method: string, params: unknown[]): Promise<unknown> {
      return Promise.resolve().then(() => {
        if (method === 'eth_chainId') {
          return responses.chainId ?? BASE_CHAIN_ID
        }

        if (method === 'eth_getCode') {
          return responses.code ?? '0x60006000'
        }

        if (method === 'eth_call') {
          const call = params[0] as { data?: string }
          const selector = call?.data

          if (selector === SELECTORS.name) {
            if (responses.nameError) throwRpcError(responses.nameError)
            return responses.name ?? encodeString('Example Token')
          }

          if (selector === SELECTORS.symbol) {
            if (responses.symbolError) throwRpcError(responses.symbolError)
            return responses.symbol ?? encodeString('EXM')
          }

          if (selector === SELECTORS.decimals) {
            if (responses.decimalsError) {
              throwRpcError(responses.decimalsError)
            }
            return responses.decimals ?? encodeUint(18n)
          }
        }

        throw new Error(`Unexpected RPC request: ${method}`)
      })
    },
  }
}

function fixedDate(): Date {
  return new Date('2026-12-24T12:00:00.000Z')
}

describe('inspectEvmToken', () => {
  it('rejects an invalid address without making RPC requests', async () => {
    const rpc = createRpc()

    const result = await inspectEvmToken(
      rpc,
      'base',
      'not-an-address',
      fixedDate,
    )

    expect(result.status).toBe('inconclusive')
    expect(result.findings.map((item) => item.code)).toContain(
      'invalid_contract_address',
    )
    expect(result.checkedAt).toBe('2026-12-24T12:00:00.000Z')
  })

  it('refuses to inspect a contract when the RPC chain ID does not match', async () => {
    const rpc = createRpc({ chainId: ETHEREUM_CHAIN_ID })

    const result = await inspectEvmToken(
      rpc,
      'base',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('inconclusive')
    expect(result.findings.map((item) => item.code)).toContain(
      'network_mismatch',
    )
  })

  it('reports an address without bytecode as unrecognized, not fraudulent', async () => {
    const rpc = createRpc({ code: '0x' })

    const result = await inspectEvmToken(
      rpc,
      'base',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('unrecognized')
    expect(result.findings.map((item) => item.code)).toContain(
      'contract_code_missing',
    )
    expect(result.findings.some((item) => item.severity === 'critical')).toBe(
      false,
    )
  })

  it('recognizes a contract with decodable ERC-20 metadata', async () => {
    const rpc = createRpc()

    const result = await inspectEvmToken(
      rpc,
      'base',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('recognized')
    expect(result.checkedAt).toBe('2026-12-24T12:00:00.000Z')

    const codes = result.findings.map((item) => item.code)

    expect(codes).toContain('contract_code_present')
    expect(codes).toContain('erc20_name_available')
    expect(codes).toContain('erc20_symbol_available')
    expect(codes).toContain('erc20_decimals_valid')
  })

  it('accepts Ethereum mainnet when its chain ID matches', async () => {
    const rpc = createRpc({ chainId: ETHEREUM_CHAIN_ID })

    const result = await inspectEvmToken(
      rpc,
      'ethereum',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('recognized')
  })

  it('does not accept decimals greater than 255', async () => {
    const rpc = createRpc({
      decimals: encodeUint(256n),
    })

    const result = await inspectEvmToken(
      rpc,
      'base',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('inconclusive')
    expect(result.findings.map((item) => item.code)).toContain(
      'erc20_decimals_out_of_range',
    )
  })

  it('does not assume decimals when the contract does not return them', async () => {
    const rpc = createRpc({
      decimals: '0x',
    })

    const result = await inspectEvmToken(
      rpc,
      'base',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('inconclusive')
    expect(result.findings.map((item) => item.code)).toContain(
      'erc20_decimals_unavailable',
    )
  })

  it('treats reverted optional metadata calls as unavailable', async () => {
    const rpc = createRpc({
      nameError: new Error('execution reverted'),
      symbolError: new Error('execution reverted'),
    })

    const result = await inspectEvmToken(
      rpc,
      'base',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('recognized')

    const codes = result.findings.map((item) => item.code)

    expect(codes).toContain('erc20_metadata_incomplete')
    expect(codes).toContain('erc20_decimals_valid')
  })

  it('returns inconclusive when a required RPC request fails', async () => {
    const rpc: TokenSecurityRpc = {
      request(method: string): Promise<unknown> {
        return Promise.resolve().then(() => {
          if (method === 'eth_chainId') return BASE_CHAIN_ID
          throw new Error('RPC connection unavailable')
        })
      },
    }

    const result = await inspectEvmToken(
      rpc,
      'base',
      CONTRACT,
      fixedDate,
    )

    expect(result.status).toBe('inconclusive')
    expect(result.findings.map((item) => item.code)).toContain(
      'inspection_rpc_unavailable',
    )
  })

  it('accepts Arbitrum and Polygon when their chain IDs match', async () => {
    for (const [network, chainId] of [['arbitrum', '0xa4b1'], ['polygon', '0x89']] as const) {
      const result = await inspectEvmToken(
        createRpc({ chainId }),
        network,
        CONTRACT,
        fixedDate,
      )

      expect(result.status).toBe('recognized')
    }
  })
})
