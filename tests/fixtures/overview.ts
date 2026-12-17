import type { ActivityItem, Section, TokenHolding, WalletOverview } from '../../src/shared/wallet'
import { HASH_1, OTHER, TOKEN_A, WALLET } from './blockscout'

const at = '2026-12-16T13:30:00.000Z'
export const ok = <T,>(data: T, source: 'rpc' | 'blockscout' = 'blockscout'): Section<T> => ({ status: 'ok', source, fetchedAt: at, cached: false, data })
export const fail = (code: 'provider_unavailable' | 'provider_timeout' | 'provider_rate_limited' = 'provider_unavailable', source: 'rpc' | 'blockscout' = 'blockscout'): Section<never> => ({
  status: 'error',
  source,
  fetchedAt: at,
  cached: false,
  error: { code, message: 'server text that the UI must not show' },
})

export const token = (over: Partial<TokenHolding> = {}): TokenHolding => ({ standard: 'ERC-20', contract: TOKEN_A, name: 'Test Dollar', symbol: 'TUSD', decimals: 6, raw: '1500000', formatted: '1.5', logoUrl: null, flags: [], ...over })

export const activity = (over: Partial<ActivityItem> = {}): ActivityItem => ({
  id: HASH_1,
  hash: HASH_1,
  logIndex: null,
  timestamp: '2026-12-16T13:19:54.000Z',
  blockNumber: 1,
  from: OTHER,
  to: WALLET,
  direction: 'incoming',
  kind: 'native-transfer',
  status: 'success',
  statusBasis: 'indexer',
  statusDetail: null,
  valueRaw: '1500000000000000000',
  asset: { type: 'native', symbol: 'ETH', decimals: 18, raw: '1500000000000000000', formatted: '1.5' },
  method: null,
  explorerUrl: `https://sepolia.basescan.org/tx/${HASH_1}`,
  ...over,
})

export function overview(over: Partial<WalletOverview> = {}): WalletOverview {
  return {
    chain: { key: 'base-sepolia', id: 84532, name: 'Base Sepolia' },
    address: WALLET,
    generatedAt: at,
    nativeBalance: ok({ symbol: 'ETH', decimals: 18, raw: '2500000000000000000', formatted: '2.5' }, 'rpc'),
    tokens: ok({ items: [token()], dropped: 0, complete: true, nextCursor: null }),
    activity: ok({ items: [activity()], dropped: 0, complete: true, nextCursor: null, warnings: [] }),
    notes: { testnet: true, noPrices: true, historyMayBeIncomplete: true },
    ...over,
  }
}
