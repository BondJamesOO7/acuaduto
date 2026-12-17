/**
 * FIXTURES. Everything here is a controlled stand-in (fake ports answering with made up, provider-shaped data). None of it
 * is a real network answer, and no test that uses it may be read as a check against a real source.
 */
import { createWalletEngine } from '../../server/engine/engine'
import type { BlockscoutPort } from '../../server/engine/providers/blockscout'
import { createDataLayer, type DataLayer } from '../../server/intelligence/dataLayer'
import { SourceRegistry, defaultSources } from '../../server/intelligence/sources'
import { lookupActiveChain } from '../../src/shared/intelligence/chain'
import { HASH_1, HASH_2, OTHER, TOKEN_A, WALLET, page, tokenRow, transferRow, txRow } from './blockscout'

export const CHAIN = (() => {
  const found = lookupActiveChain('base-sepolia')
  if (!found.ok) throw new Error('catalog')
  return found.chain
})()

export interface Calls {
  balance: number
  tokens: number
  txs: number
  transfers: number
}

export function makeLayer(
  over: Partial<BlockscoutPort> = {},
  options: { balance?: () => Promise<bigint>; indexer?: boolean; now?: () => number } = {},
): { layer: DataLayer; calls: Calls; engine: ReturnType<typeof createWalletEngine> } {
  const calls: Calls = { balance: 0, tokens: 0, txs: 0, transfers: 0 }
  const indexer = options.indexer ?? true
  const blockscout: BlockscoutPort = {
    listTokens: () => ((calls.tokens += 1), Promise.resolve(page([tokenRow()]))),
    listTransactions: () => ((calls.txs += 1), Promise.resolve(page([txRow({ hash: HASH_1, from: WALLET, to: OTHER, value: '5' })]))),
    listTokenTransfers: () => ((calls.transfers += 1), Promise.resolve(page([transferRow({ hash: HASH_2, from: OTHER, to: WALLET })]))),
    ...over,
  }
  const engine = createWalletEngine({
    rpc: { getBalance: () => ((calls.balance += 1), options.balance ? options.balance() : Promise.resolve(3n * 10n ** 18n)) },
    blockscout: indexer ? blockscout : null,
    now: options.now,
  })
  const layer = createDataLayer({ bindings: [{ chain: CHAIN, engine }], registry: new SourceRegistry(defaultSources({ indexerEnabled: indexer })), now: options.now })
  return { layer, calls, engine }
}

export { HASH_1, HASH_2, OTHER, TOKEN_A, WALLET }
