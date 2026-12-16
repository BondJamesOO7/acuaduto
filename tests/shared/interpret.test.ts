import { describe, expect, test } from 'bun:test'
import { interpretActivity, METHOD_TYPES, ACTIVITY_TYPES } from '../../src/shared/interpret'
import { translations } from '../../src/lib/translations'
import { TYPE_LABELS, STATUS_LABELS } from '../../src/features/wallets/format'
import { MARKET, SPENDER, decodedApprove, sampleHistory, txItems, transferItems, HASH_1, HASH_2, OTHER, TOKEN_A, WALLET } from '../fixtures/activityItems'
import { transferRow, txRow } from '../fixtures/blockscout'
import { mergeActivity } from '../../server/engine/normalize/activity'

const typeOf = (hash: string, list = sampleHistory()) => {
  const item = list.find((i) => i.hash.startsWith(hash))
  if (!item) throw new Error(`missing ${hash}`)
  return { item, ...interpretActivity(item) }
}

describe('interpretActivity', () => {
  const history = sampleHistory()
  test('a native transfer out is "sent", by the addresses, not inferred', () => {
    expect(typeOf(HASH_1, history)).toMatchObject({ type: 'transfer-sent', basis: 'native-value', inferred: false })
  })
  test('a token transfer in is "received", from the transfer event', () => {
    expect(typeOf(HASH_2, history)).toMatchObject({ type: 'transfer-received', basis: 'token-transfer-event', inferred: false })
  })
  test('approve is an approval, never a transfer, and says it rests on the method name', () => {
    const r = typeOf(`0x${'c'.repeat(8)}`, history)
    expect(r).toMatchObject({ type: 'approval', basis: 'method-name', inferred: true, method: 'approve' })
    expect(r.item.asset).toBeNull()
  })
  test('bet and createMarket are recognized by their exact method names, even when the transaction failed', () => {
    expect(typeOf('0x' + 'd'.repeat(8), history)).toMatchObject({ type: 'bet', inferred: true })
    expect(typeOf('0x' + 'd'.repeat(8), history).item.status).toBe('failed')
    expect(typeOf('0x' + 'e'.repeat(8), history)).toMatchObject({ type: 'create-market', inferred: true })
  })
  test('any other method is a plain contract interaction and nothing more is claimed', () => {
    expect(typeOf('0x' + 'f'.repeat(8), history)).toMatchObject({ type: 'contract-interaction', inferred: false, method: 'resolve' })
  })
  test('names that only look similar are not recognized (exact, case sensitive)', () => {
    for (const method of ['Bet', 'betting', 'createmarket', 'createMarketV2', 'approveAll', 'placeBet', 'APPROVE']) {
      expect(interpretActivity({ kind: 'contract-call', direction: 'outgoing', method }).type).toBe('contract-interaction')
    }
  })
  test('a contract call named "transfer" with no transfer event is not read as a transfer', () => {
    const items = txItems([txRow({ hash: HASH_1, types: ['contract_call'], method: 'transfer', to: TOKEN_A })])
    expect(interpretActivity(items[0]).type).toBe('contract-interaction')
  })
  test('a contract call without a decoded method is a contract interaction', () => {
    expect(interpretActivity({ kind: 'contract-call', direction: 'outgoing', method: null }).type).toBe('contract-interaction')
  })
  test('creation, unknown kinds and transfers that do not involve the wallet', () => {
    expect(interpretActivity({ kind: 'contract-creation', direction: 'outgoing', method: null }).type).toBe('contract-creation')
    expect(interpretActivity({ kind: 'unknown', direction: 'other', method: null })).toMatchObject({ type: 'unidentified', basis: 'none' })
    expect(interpretActivity({ kind: 'token-transfer', direction: 'other', method: null }).type).toBe('unidentified')
    expect(interpretActivity({ kind: 'native-transfer', direction: 'self', method: null }).type).toBe('transfer-self')
  })
  test('a bet that also moves tokens keeps its own row next to the transfer: two events, one transaction', () => {
    const txs = txItems([txRow({ hash: HASH_2, from: WALLET, to: MARKET, types: ['contract_call', 'token_transfer'], method: 'bet' })])
    const transfers = transferItems([transferRow({ hash: HASH_2, from: WALLET, to: MARKET, method: 'bet' })])
    const merged = [...txs, ...transfers]
    expect(merged.map((i) => interpretActivity(i).type).sort()).toEqual(['bet', 'transfer-sent'])
    expect(new Set(merged.map((i) => i.hash)).size).toBe(1)
  })
  test('the method table is exactly what the docs promise', () => {
    expect(METHOD_TYPES).toEqual({ approve: 'approval', bet: 'bet', createMarket: 'create-market' })
    expect(ACTIVITY_TYPES).toHaveLength(9)
  })
})

describe('approval details come only from a decoded approve(address,uint256)', () => {
  test('an ERC-20 style allowance, and the maximum value', () => {
    const rows = [
      { ...txRow({ hash: HASH_1, types: ['contract_call'], method: 'approve', to: TOKEN_A }), decoded_input: decodedApprove({ name: 'value', value: '5000000' }) },
      { ...txRow({ hash: HASH_2, types: ['contract_call'], method: 'approve', to: TOKEN_A }), decoded_input: decodedApprove({ name: 'value', value: (2n ** 256n - 1n).toString() }) },
    ]
    const [a, b] = txItems(rows)
    expect(a.approval).toEqual({ spender: SPENDER, kind: 'amount', raw: '5000000' })
    expect(b.approval?.raw).toBe('115792089237316195423570985008687907853269984665640564039457584007913129639935')
  })
  test('an NFT style approve names a token id, not an amount (seen on real Base Sepolia data)', () => {
    const [item] = txItems([{ ...txRow({ types: ['contract_call'], method: 'approve' }), decoded_input: decodedApprove({ name: 'tokenId', value: '26348706956978048466944' }) }])
    expect(item.approval).toEqual({ spender: SPENDER, kind: 'token-id', raw: '26348706956978048466944' })
  })
  test('no approval info when the input is missing, malformed or not approve()', () => {
    const rows = [
      txRow({ hash: HASH_1, types: ['contract_call'], method: 'approve' }),
      { ...txRow({ hash: HASH_2, types: ['contract_call'], method: 'approve' }), decoded_input: { method_call: 'approve(address,uint256)', parameters: [{ type: 'address', value: 'nope' }, { type: 'uint256', value: '1' }] } },
      { ...txRow({ hash: `0x${'9'.repeat(64)}`, types: ['contract_call'], method: 'transfer' }), decoded_input: decodedApprove({ name: 'value', value: '1' }) },
    ]
    const items = txItems(rows)
    expect(items.slice(0, 2).every((i) => i.approval === undefined)).toBe(true)
    expect(items[2].approval).toBeDefined() // the signature says approve(...), so the decoded input is used; the method name is not
    expect(interpretActivity(items[2]).type).toBe('contract-interaction')
  })
})

describe('status: reported by the source, never "rejected"', () => {
  test('success, failed and pending come from the indexer status', () => {
    const items = txItems([txRow({ hash: HASH_1, status: 'ok' }), txRow({ hash: HASH_2, status: 'error' }), txRow({ hash: `0x${'8'.repeat(64)}`, status: null, block: null, timestamp: null })])
    expect(items.map((i) => i.status)).toEqual(['success', 'failed', 'pending'])
    expect(items.every((i) => i.statusBasis === 'indexer')).toBe(true)
  })
  test('a failed transaction keeps the indexer reason, except the placeholder', () => {
    const items = txItems([{ ...txRow({ hash: HASH_1, status: 'error' }), result: 'out_of_gas' }, { ...txRow({ hash: HASH_2, status: 'error' }), result: 'awaiting_internal_transactions' }, txRow({ hash: `0x${'7'.repeat(64)}` })])
    expect(items.map((i) => i.statusDetail)).toEqual(['out_of_gas', null, null])
  })
  test('a transfer without a transaction row is completed by its event, and says so', () => {
    const [t] = transferItems([transferRow()])
    expect(t).toMatchObject({ status: 'success', statusBasis: 'event' })
  })
  test('a transfer takes the real status of its transaction when the transaction row is present', () => {
    const txs = txItems([txRow({ hash: HASH_2, from: WALLET, to: TOKEN_A, types: ['contract_call'], method: 'transfer', status: 'error' })])
    const transfers = transferItems([transferRow({ hash: HASH_2, from: WALLET, to: OTHER })])
    const [row] = mergeActivity(txs, transfers)
    expect(row).toMatchObject({ kind: 'token-transfer', status: 'failed', statusBasis: 'indexer' })
  })
  test('nothing in the product ever says "rejected"', () => {
    const everyLabel = [...Object.values(TYPE_LABELS), ...Object.values(STATUS_LABELS), ...Object.keys(translations.pt), ...Object.values(translations.pt), ...Object.keys(translations.es), ...Object.values(translations.es)]
    expect(everyLabel.filter((l) => /rejected|rejeitad|rechazad/i.test(l))).toEqual([])
    expect(['success', 'failed', 'pending', 'unknown'].includes('rejected')).toBe(false)
  })
})

describe('labels are translated', () => {
  test('every type and status label has Portuguese and Spanish text', () => {
    for (const label of [...Object.values(TYPE_LABELS), ...Object.values(STATUS_LABELS)]) {
      expect(translations.pt[label] ?? '').not.toBe('')
      expect(translations.es[label] ?? '').not.toBe('')
    }
    expect(translations.pt['Completed']).toBe('Concluída')
    expect(translations.pt['Failed']).toBe('Falhou')
    expect(translations.pt['Pending']).toBe('Pendente')
    expect(translations.pt['Contract interaction']).toBe('Interação com contrato')
    expect(translations.pt['Unidentified activity']).toBe('Atividade não identificada')
  })
})
