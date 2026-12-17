import { buildWalletContext, type ContextOptions } from '../../src/shared/intelligence/context.js'
import { lookupActiveChain } from '../../src/shared/intelligence/chain.js'
import type { WalletContext } from '../../src/shared/intelligence/types.js'
import { validateWalletDataSet } from '../../src/shared/intelligence/validate.js'
import { SUPPORTED_CHAIN } from '../../src/shared/wallet.js'
import { loadConfig, type EngineConfig } from '../engine/config.js'
import { EngineError } from '../engine/errors.js'
import { sharedRuntime, type Runtime } from '../engine/handler.js'
import { createDataLayer, type DataLayer, type WalletDataRequest } from './dataLayer.js'
import { SourceRegistry, defaultSources } from './sources.js'

export { createDataLayer } from './dataLayer.js'
export type { DataLayer, WalletDataRequest } from './dataLayer.js'

/** Builds the data layer over an existing runtime (the same engine, cache and adapters the API endpoints use). */
export function createDataLayerFor(runtime: Runtime, config: EngineConfig = loadConfig(process.env), now?: () => number): DataLayer {
  const found = lookupActiveChain('base-sepolia')
  // The engine is bound to one chain. Refuse to start if the catalog and the engine ever disagree about it.
  if (!found.ok || found.chain.chainId !== SUPPORTED_CHAIN.id) throw new Error('The chain catalog and the engine disagree about Base Sepolia.')
  return createDataLayer({
    bindings: [{ chain: found.chain, engine: runtime.engine }],
    registry: new SourceRegistry(defaultSources({ indexerEnabled: config.blockscoutEnabled })),
    now,
  })
}

let shared: DataLayer | null = null
/** The data layer of this server instance. It shares the engine (and so the cache) with the wallet endpoints. */
export function sharedDataLayer(): DataLayer {
  shared ??= createDataLayerFor(sharedRuntime())
  return shared
}

/**
 * A wallet's context: reads the data through the layer, checks the dataset at the boundary, and builds the context.
 * An invalid dataset is a bug in the layer, so it fails loudly instead of feeding wrong data to the next engines.
 */
export async function getWalletContext(layer: DataLayer, request: WalletDataRequest, options?: ContextOptions): Promise<WalletContext> {
  const data = await layer.getWalletData(request)
  const checked = validateWalletDataSet(data)
  if (!checked.ok) {
    // Only the count is logged: the problems can quote data.
    console.error('wallet dataset failed validation:', checked.errors.length)
    throw new EngineError('internal_error')
  }
  return buildWalletContext(checked.value, options)
}
