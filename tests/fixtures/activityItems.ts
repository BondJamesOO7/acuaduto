import { normalizeTransactionsPage, normalizeTransfersPage, mergeActivity } from '../../server/engine/normalize/activity'
import type { ActivityItem } from '../../src/shared/wallet'
import { HASH_1, HASH_2, HASH_3, OTHER, TOKEN_A, TOKEN_B, WALLET, page, transferRow, txRow } from './blockscout'

const EXPLORER = 'https://sepolia.basescan.org'
export const MARKET = '0x6666666666666666666666666666666666666666'
export const SPENDER = '0x7777777777777777777777777777777777777777'

export const decodedApprove = (second: { name: string; value: string }) => ({
  method_call: `approve(address spender, uint256 ${second.name})`,
  method_id: '095ea7b3',
  parameters: [
    { name: 'spender', type: 'address', value: SPENDER },
    { name: second.name, type: 'uint256', value: second.value },
  ],
})

/** Normalized rows built from provider-shaped fixtures, exactly as the engine builds them. */
export function txItems(rows: unknown[]): ActivityItem[] {
  return normalizeTransactionsPage(page(rows), WALLET, EXPLORER).items
}
export function transferItems(rows: unknown[]): ActivityItem[] {
  return normalizeTransfersPage(page(rows), WALLET, EXPLORER).items
}

export function sampleHistory(): ActivityItem[] {
  const txs = txItems([
    txRow({ hash: HASH_1, from: WALLET, to: OTHER, value: '1000000000000000000', timestamp: '2026-12-16T12:00:00Z' }),
    { ...txRow({ hash: HASH_3, from: WALLET, to: TOKEN_B, types: ['contract_call'], method: 'approve', timestamp: '2026-12-16T11:00:00Z' }), decoded_input: decodedApprove({ name: 'value', value: '2'.repeat(10) }) },
    txRow({ hash: `0x${'d'.repeat(64)}`, from: WALLET, to: MARKET, types: ['contract_call'], method: 'bet', status: 'error', timestamp: '2026-12-16T10:00:00Z' }),
    txRow({ hash: `0x${'e'.repeat(64)}`, from: WALLET, to: MARKET, types: ['contract_call'], method: 'createMarket', timestamp: '2026-12-16T09:00:00Z' }),
    txRow({ hash: `0x${'f'.repeat(64)}`, from: WALLET, to: MARKET, types: ['contract_call'], method: 'resolve', status: null, block: null, timestamp: null }),
  ])
  const transfers = transferItems([transferRow({ hash: HASH_2, from: OTHER, to: WALLET, timestamp: '2026-12-16T12:30:00Z', symbol: 'TUSD' })])
  return mergeActivity(txs, transfers)
}
export { HASH_1, HASH_2, HASH_3, OTHER, TOKEN_A, TOKEN_B, WALLET }
