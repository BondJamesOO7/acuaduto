
import type {
  TokenSecurityFinding,
  TokenSecuritySummary,
} from '../../src/shared/networkData.js'
import type {
  TokenSecurityNetwork,
  TokenSecurityRpc,
} from './types.js'

const CHAIN_IDS: Record<TokenSecurityNetwork, bigint> = {
  base: 8453n,
  ethereum: 1n,
  arbitrum: 42161n,
  polygon: 137n,
}

const ERC20_SELECTORS = {
  name: '0x06fdde03',
  symbol: '0x95d89b41',
  decimals: '0x313ce567',
} as const

const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/
const HEX_PATTERN = /^0x(?:[0-9a-fA-F]{2})*$/

function finding(
  code: string,
  severity: TokenSecurityFinding['severity'],
  title: string,
  detail: string,
): TokenSecurityFinding {
  return { code, severity, title, detail }
}

function summary(
  status: TokenSecuritySummary['status'],
  findings: TokenSecurityFinding[],
  now: () => Date,
): TokenSecuritySummary {
  return {
    status,
    checkedAt: now().toISOString(),
    findings,
  }
}

function asHex(value: unknown): string | null {
  if (typeof value !== 'string' || !HEX_PATTERN.test(value)) return null
  return value
}

function hexToBytes(value: string): Uint8Array {
  const hex = value.slice(2)
  const bytes = new Uint8Array(hex.length / 2)

  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }

  return bytes
}

function decodeAbiString(value: string): string | null {
  const bytes = hexToBytes(value)
  if (bytes.length < 64) return null

  try {
    const offset = Number(BigInt(`0x${value.slice(2, 66)}`))
    if (!Number.isSafeInteger(offset) || offset < 32 || offset + 32 > bytes.length) {
      return null
    }

    const length = Number(
      BigInt(`0x${value.slice(2 + offset * 2, 2 + (offset + 32) * 2)}`),
    )

    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      offset + 32 + length > bytes.length
    ) {
      return null
    }

    const decoded = new TextDecoder('utf-8', { fatal: true })
      .decode(bytes.slice(offset + 32, offset + 32 + length))
      .replace(/\0/g, '')
      .trim()

    return decoded || null
  } catch {
    return null
  }
}

function decodeBytes32String(value: string): string | null {
  const bytes = hexToBytes(value)
  if (bytes.length !== 32) return null

  const end = bytes.indexOf(0)
  const content = end === -1 ? bytes : bytes.slice(0, end)

  try {
    const decoded = new TextDecoder('utf-8', { fatal: true })
      .decode(content)
      .trim()

    return decoded || null
  } catch {
    return null
  }
}

function decodeString(value: string): string | null {
  return decodeAbiString(value) ?? decodeBytes32String(value)
}

function decodeUint(value: string): bigint | null {
  if (!/^0x[0-9a-fA-F]+$/.test(value)) return null

  try {
    return BigInt(value)
  } catch {
    return null
  }
}

function isExecutionRevert(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)

  return /execution reverted|call exception|revert reason|VM execution error/i.test(
    message,
  )
}

async function callMetadata(
  rpc: TokenSecurityRpc,
  contract: string,
  selector: string,
): Promise<string | null> {
  try {
    const result = await rpc.request('eth_call', [
      { to: contract, data: selector },
      'latest',
    ])

    return asHex(result)
  } catch (error) {
    if (isExecutionRevert(error)) return null
    throw error
  }
}

/**
 * Performs conservative, read-only checks on an EVM token contract.
 *
 * This inspection does not prove that a token is safe, tradable, audited,
 * or free from malicious functionality.
 */
export async function inspectEvmToken(
  rpc: TokenSecurityRpc,
  network: TokenSecurityNetwork,
  contract: string,
  now: () => Date = () => new Date(),
): Promise<TokenSecuritySummary> {
  const findings: TokenSecurityFinding[] = []

  if (!ADDRESS_PATTERN.test(contract)) {
    return summary(
      'inconclusive',
      [
        finding(
          'invalid_contract_address',
          'warning',
          'Invalid contract address',
          'The supplied value is not a valid 20-byte EVM address. No on-chain inspection was performed.',
        ),
      ],
      now,
    )
  }

  const normalizedContract = contract.toLowerCase()

  try {
    const chainIdResult = await rpc.request('eth_chainId', [])
    const chainId = typeof chainIdResult === 'string'
      ? decodeUint(chainIdResult)
      : null

    if (chainId === null) {
      throw new Error('Invalid chain ID response')
    }

    if (chainId !== CHAIN_IDS[network]) {
      return summary(
        'inconclusive',
        [
          finding(
            'network_mismatch',
            'warning',
            'Network mismatch',
            'The RPC endpoint returned a different chain ID than the network requested. The contract was not inspected.',
          ),
        ],
        now,
      )
    }

    const codeResult = await rpc.request('eth_getCode', [
      normalizedContract,
      'latest',
    ])
    const code = asHex(codeResult)

    if (code === null) {
      throw new Error('Invalid contract bytecode response')
    }

    if (code === '0x') {
      return summary(
        'unrecognized',
        [
          finding(
            'contract_code_missing',
            'warning',
            'No contract bytecode found',
            'The address returned no bytecode on this network. This does not by itself establish fraud; the address may be incorrect, unavailable, or not a contract.',
          ),
        ],
        now,
      )
    }

    findings.push(
      finding(
        'contract_code_present',
        'info',
        'Contract bytecode found',
        'The address has bytecode on the requested network. This confirms a contract exists, but does not establish that its behavior is safe.',
      ),
    )

    const [nameResult, symbolResult, decimalsResult] = await Promise.all([
      callMetadata(rpc, normalizedContract, ERC20_SELECTORS.name),
      callMetadata(rpc, normalizedContract, ERC20_SELECTORS.symbol),
      callMetadata(rpc, normalizedContract, ERC20_SELECTORS.decimals),
    ])

    const name = nameResult ? decodeString(nameResult) : null
    const symbol = symbolResult ? decodeString(symbolResult) : null
    const decimalsValue = decimalsResult ? decodeUint(decimalsResult) : null

    if (name !== null) {
      findings.push(
        finding(
          'erc20_name_available',
          'info',
          'Token name available',
          'The contract returned a decodable name value. Token names are self-reported by contracts and can be copied or impersonated.',
        ),
      )
    }

    if (symbol !== null) {
      findings.push(
        finding(
          'erc20_symbol_available',
          'info',
          'Token symbol available',
          'The contract returned a decodable symbol value. Symbols are not unique identifiers and can be copied by unrelated tokens.',
        ),
      )
    }

    if (decimalsValue === null) {
      findings.push(
        finding(
          'erc20_decimals_unavailable',
          'warning',
          'Token decimals unavailable',
          'The contract did not return a decodable decimals value. The engine cannot validate the token precision or independently confirm standard ERC-20 metadata.',
        ),
      )

      return summary('inconclusive', findings, now)
    }

    if (decimalsValue > 255n) {
      findings.push(
        finding(
          'erc20_decimals_out_of_range',
          'warning',
          'Token decimals outside valid range',
          'The returned decimals value exceeds the uint8 range used by the ERC-20 decimals convention. The token amount must not be calculated using this value.',
        ),
      )

      return summary('inconclusive', findings, now)
    }

    findings.push(
      finding(
        'erc20_decimals_valid',
        'info',
        'Token decimals are interpretable',
        `The contract returned a decimals value of ${decimalsValue.toString()}, within the uint8 range. This validates the format of the value, not the token's safety.`,
      ),
    )

    if (name === null || symbol === null) {
      findings.push(
        finding(
          'erc20_metadata_incomplete',
          'info',
          'Some token metadata is unavailable',
          'The contract did not return a decodable name or symbol. Some legitimate contracts omit these optional metadata methods.',
        ),
      )
    }

    return summary('recognized', findings, now)
  } catch {
    return summary(
      'inconclusive',
      [
        ...findings,
        finding(
          'inspection_rpc_unavailable',
          'warning',
          'On-chain inspection incomplete',
          'A required RPC request failed or returned an invalid response. The engine cannot draw a conclusion from incomplete data.',
        ),
      ],
      now,
    )
  }
}
