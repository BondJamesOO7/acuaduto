
import { createTokenSecurityRpc } from '../networks/evm.js'
import type { ReaderDeps } from '../networks/common.js'
import { inspectEvmToken } from './evm.js'
import { withReputation } from './reputation.js'
import { createTokenSecurityService } from './service.js'
import type {
  TokenSecurityAnalyzer,
} from './types.js'

export interface TokenSecurityRuntimeOptions {
  env?: Record<string, string | undefined>
  deps?: ReaderDeps
}

const EVM_NETWORKS = new Set(['base', 'ethereum', 'arbitrum', 'polygon'])
const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/

export function createTokenSecurityRuntime(
  options: TokenSecurityRuntimeOptions = {},
) {
  const deps: ReaderDeps = options.deps ?? { timeoutMs: 9000 }

  const evmAnalyzer: TokenSecurityAnalyzer = {
    normalizeAssetId: (assetId) => assetId.trim().toLowerCase(),

    isValidAssetId: (assetId) => EVM_ADDRESS_PATTERN.test(assetId),

    inspect: (network, assetId, now) => {
      const rpc = createTokenSecurityRpc(network, deps)

      return withReputation(
        network,
        assetId,
        inspectEvmToken(rpc, network, assetId, now),
        fetch,
      )
    },
  }

  const service = createTokenSecurityService({
    analyzerFor: (network) =>
      EVM_NETWORKS.has(network) ? evmAnalyzer : null,
  })

  return { service }
}
