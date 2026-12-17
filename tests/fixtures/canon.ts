/** FIXTURES: hand made canonical records for the Context Engine tests. Not real data. */
import { entityId } from '../../src/shared/intelligence/ids'
import { DATA_SCHEMA, type ActivityDatasetData, type CanonicalEvent, type CanonicalToken, type CanonicalTransaction, type DataResult, type Provenance, type SourceRef, type WalletDataSet } from '../../src/shared/intelligence/types'

export const BASE = 'eip155:84532'
export const OTHER_NET = 'eip155:11155111'
export const W = '0x1111111111111111111111111111111111111111'
export const W2 = '0x9999999999999999999999999999999999999999'
export const CP = '0x2222222222222222222222222222222222222222'
export const MARKET = '0x6666666666666666666666666666666666666666'
export const TOK = '0x3333333333333333333333333333333333333333'
export const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}`

export const TX_SOURCE: SourceRef = { id: 'blockscout', capability: 'account-transactions' }
export const EV_SOURCE: SourceRef = { id: 'blockscout', capability: 'token-transfers' }
export const TOKEN_SOURCE: SourceRef = { id: 'blockscout', capability: 'token-holdings' }

const party = (net: string, a: string) => ({ id: entityId.address(net, a), address: a })

export function tx(n: number, over: Omit<Partial<CanonicalTransaction>, 'from' | 'to'> & { net?: string; from?: string | null; to?: string | null; contract?: boolean } = {}): CanonicalTransaction {
  const net = over.net ?? BASE
  const h = hash(n)
  const { net: _n, from, to, contract, ...rest } = over
  return {
    id: entityId.tx(net, h),
    chain: entityId.chain(net),
    hash: h,
    block: { id: entityId.block(net, 1000 + n), number: 1000 + n },
    timestamp: '2026-12-16T10:00:00.000Z',
    from: from === null ? null : party(net, from ?? W),
    to: to === null ? null : party(net, to ?? CP),
    toKind: contract ? 'contract' : 'unknown',
    value: { raw: '0', decimals: 18, symbol: 'ETH', asset: entityId.native(net) },
    method: contract ? 'createMarket' : null,
    kind: contract ? 'contract-call' : 'native-transfer',
    status: 'success',
    statusBasis: 'indexer',
    statusDetail: null,
    approval: null,
    ...rest,
  }
}

export function ev(n: number, logIndex: number, over: Omit<Partial<CanonicalEvent>, 'from' | 'to'> & { net?: string; from?: string; to?: string; token?: string; symbol?: string | null; decimals?: number | null } = {}): CanonicalEvent {
  const net = over.net ?? BASE
  const h = hash(n)
  const { net: _n, from, to, token, symbol, decimals, ...rest } = over
  return {
    id: entityId.event(net, h, logIndex),
    chain: entityId.chain(net),
    transaction: entityId.tx(net, h),
    hash: h,
    logIndex,
    type: 'erc20-transfer',
    token: entityId.token(net, token ?? TOK),
    from: party(net, from ?? CP),
    to: party(net, to ?? W),
    amount: { raw: '1000000', decimals: decimals === undefined ? 6 : decimals, symbol: symbol === undefined ? 'TUSD' : symbol, asset: entityId.token(net, token ?? TOK) },
    block: { id: entityId.block(net, 1000 + n), number: 1000 + n },
    timestamp: '2026-12-16T10:00:00.000Z',
    status: 'success',
    statusBasis: 'event',
    method: null,
    ...rest,
  }
}

export function token(over: Partial<CanonicalToken> & { net?: string; address?: string } = {}): CanonicalToken {
  const net = over.net ?? BASE
  const a = over.address ?? TOK
  const { net: _n, address: _a, ...rest } = over
  return { id: entityId.token(net, a), chain: entityId.chain(net), contract: party(net, a), standard: 'ERC-20', name: 'Test Dollar', symbol: 'TUSD', decimals: 6, logoUrl: null, identity: 'unverified', flags: [], ...rest }
}

export const prov = (over: Partial<Provenance> = {}, sources: SourceRef[] = [TX_SOURCE, EV_SOURCE]): Provenance => ({
  sources,
  chain: entityId.chain(BASE),
  subject: entityId.address(BASE, W),
  retrievedAt: '2026-12-16T12:00:00.000Z',
  derivation: 'direct',
  state: 'complete',
  warnings: [],
  cached: false,
  ...over,
})

export function activityResult(txs: CanonicalTransaction[], events: CanonicalEvent[], over: { order?: string[]; status?: 'ok' | 'partial' | 'empty'; provenance?: Partial<Provenance> } = {}): DataResult<ActivityDatasetData> {
  return {
    status: over.status ?? (txs.length + events.length === 0 ? 'empty' : 'ok'),
    data: { transactions: txs, events, order: over.order ?? [...txs.map((t) => t.id), ...events.map((e) => e.id)], nextCursor: null, dropped: 0 },
    provenance: prov(over.provenance),
  }
}

export function dataset(activity: DataResult<ActivityDatasetData> | null, extra: Partial<WalletDataSet> = {}): WalletDataSet {
  return {
    schema: DATA_SCHEMA,
    chain: { id: entityId.chain(BASE), key: 'base-sepolia', caip2: BASE, name: 'Base Sepolia' },
    wallet: party(BASE, W),
    requestedAt: '2026-12-16T12:00:00.000Z',
    nativeBalance: null,
    tokens: null,
    activity,
    ...extra,
  }
}
