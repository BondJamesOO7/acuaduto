
import { createTokenSecurityRpc } from '../networks/evm.js'
import { createTokenSecurityService } from './service.js'
import type { ReaderDeps } from '../networks/common.js'
import type { TokenSecurityNetwork } from './types.js'

export interface TokenSecurityRuntimeOptions {
  env?: Record<string, string | undefined>
  deps?: ReaderDeps
}

export function createTokenSecurityRuntime(
  options: TokenSecurityRuntimeOptions = {},
) {
  const env = options.env ?? process.env
  const deps: ReaderDeps = options.deps ?? { timeoutMs: 9000 }

  const service = createTokenSecurityService({
    rpcFor: (network: TokenSecurityNetwork) =>
      createTokenSecurityRpc(network, deps),
  })

  return { service }
}
