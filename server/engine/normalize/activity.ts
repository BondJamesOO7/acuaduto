import { parseAddress, sameAddress, type Address } from '../../../src/shared/address.js'
import { parseDecimals, parseRaw, toDecimalString } from '../../../src/shared/units.js'
import type { ActivityItem, TxDirection, TxKind, TxStatus } from '../../../src/shared/wallet.js'
import { sanitizeParams, type CursorParams } from '../cursor.js'
import { EngineError } from '../errors.js'
import { newestFirst } from '../../../src/shared/activity.js'
import { cleanText, isRecord, isoTime, safeInt, txHash } from './guards.js'

export interface ActivityPage {
  items: ActivityItem[]
  dropped: number
  next: CursorParams | null
}

function addressOf(value: unknown): Address | null {
  return isRecord(value) ? parseAddress(value.hash) : null
}

export function directionOf(from: string | null, to: string | null, wallet: string): TxDirection {
  const fromMe = sameAddress(from, wallet)
  const toMe = sameAddress(to, wallet)
  if (fromMe && toMe) return 'self'
  if (fromMe) return 'outgoing'
  if (toMe) return 'incoming'
  return 'other'
}

function statusOf(row: Record<string, unknown>, blockNumber: number | null): TxStatus {
  if (row.status === 'ok') return 'success'
  if (row.status === 'error') return 'failed'
  return blockNumber === null ? 'pending' : 'unknown'
}

function kindOf(types: string[], value: bigint, createdContract: boolean): TxKind {
  if (createdContract || types.includes('contract_creation')) return 'contract-creation'
  if (types.includes('contract_call')) return 'contract-call'
  if (types.includes('coin_transfer') || value > 0n) return 'native-transfer'
  return 'unknown'
}

/** The transactions list of an address: native transfers, contract calls and contract creations, each with a direction and a status. */
export function normalizeTransactionsPage(page: unknown, wallet: Address, explorerUrl: string): ActivityPage {
  if (!isRecord(page) || !Array.isArray(page.items)) throw new EngineError('provider_bad_response')
  const items: ActivityItem[] = []
  let dropped = 0
  for (const row of page.items as unknown[]) {
    const item = normalizeTransaction(row, wallet, explorerUrl)
    if (item) items.push(item)
    else dropped += 1
  }
  return { items, dropped, next: page.next_page_params ? sanitizeParams(page.next_page_params) : null }
}

function normalizeTransaction(row: unknown, wallet: Address, explorerUrl: string): ActivityItem | null {
  if (!isRecord(row)) return null
  const hash = txHash(row.hash)
  const value = parseRaw(row.value ?? '0')
  if (!hash || value === null) return null
  const from = addressOf(row.from)
  const to = addressOf(row.to)
  const blockNumber = safeInt(row.block_number)
  const types = Array.isArray(row.transaction_types) ? row.transaction_types.filter((t): t is string => typeof t === 'string') : []
  const kind = kindOf(types, value, isRecord(row.created_contract) || typeof row.created_contract === 'string')
  const showsValue = kind === 'native-transfer' || value > 0n
  return {
    id: hash,
    hash,
    timestamp: isoTime(row.timestamp),
    blockNumber,
    from,
    to,
    direction: directionOf(from, to, wallet),
    kind,
    status: statusOf(row, blockNumber),
    asset: showsValue ? { type: 'native', symbol: 'ETH', decimals: 18, raw: value.toString(), formatted: toDecimalString(value, 18) } : null,
    method: cleanText(row.method, 64),
    explorerUrl: `${explorerUrl}/tx/${hash}`,
  }
}

/** The ERC-20 transfers of an address, including tokens that others sent to it. */
export function normalizeTransfersPage(page: unknown, wallet: Address, explorerUrl: string): ActivityPage {
  if (!isRecord(page) || !Array.isArray(page.items)) throw new EngineError('provider_bad_response')
  const items: ActivityItem[] = []
  let dropped = 0
  for (const row of page.items as unknown[]) {
    const item = normalizeTransfer(row, wallet, explorerUrl)
    if (item === 'skip') continue
    if (item) items.push(item)
    else dropped += 1
  }
  return { items, dropped, next: page.next_page_params ? sanitizeParams(page.next_page_params) : null }
}

function normalizeTransfer(row: unknown, wallet: Address, explorerUrl: string): ActivityItem | 'skip' | null {
  if (!isRecord(row) || !isRecord(row.token) || !isRecord(row.total)) return null
  if (row.token.type !== 'ERC-20') return 'skip'
  const hash = txHash(row.transaction_hash)
  const logIndex = safeInt(row.log_index)
  const contract = parseAddress(row.token.address_hash)
  const raw = parseRaw(row.total.value)
  if (!hash || logIndex === null || !contract || raw === null) return null
  const decimals = parseDecimals(row.total.decimals ?? row.token.decimals)
  const from = addressOf(row.from)
  const to = addressOf(row.to)
  return {
    id: `${hash}:${logIndex}`,
    hash,
    timestamp: isoTime(row.timestamp),
    blockNumber: safeInt(row.block_number),
    from,
    to,
    direction: directionOf(from, to, wallet),
    kind: 'token-transfer',
    // An ERC-20 transfer event only exists when the transaction succeeded.
    status: 'success',
    asset: { type: 'token', symbol: cleanText(row.token.symbol, 24), contract, decimals, raw: raw.toString(), formatted: decimals === null ? null : toDecimalString(raw, decimals) },
    method: cleanText(row.method, 64),
    explorerUrl: `${explorerUrl}/tx/${hash}`,
  }
}

/**
 * One list from the two indexer lists. A plain call to a token contract shows up in both lists (as a transaction with no
 * ETH value and as a transfer); only the transfer is kept, and it takes the method and status of the transaction. Rows are
 * unique by id and sorted newest first.
 */
export function mergeActivity(transactions: ActivityItem[], transfers: ActivityItem[]): ActivityItem[] {
  const txByHash = new Map(transactions.map((t) => [t.hash, t]))
  const transferHashes = new Set(transfers.map((t) => t.hash))
  const enriched = transfers.map((t) => {
    const tx = txByHash.get(t.hash)
    return tx ? { ...t, method: t.method ?? tx.method, status: tx.status, blockNumber: t.blockNumber ?? tx.blockNumber } : t
  })
  const keptTransactions = transactions.filter((t) => !(transferHashes.has(t.hash) && t.asset === null))
  const byId = new Map<string, ActivityItem>()
  for (const item of [...keptTransactions, ...enriched]) if (!byId.has(item.id)) byId.set(item.id, item)
  return [...byId.values()].sort(newestFirst)
}
