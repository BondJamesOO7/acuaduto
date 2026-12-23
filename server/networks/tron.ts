import { EngineError } from '../engine/errors.js'
import { explorerLink, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeToken, TokensPage } from '../../src/shared/networkData.js'
import { parseTronAddress, tronFromHex } from '../../src/shared/tron.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'

export const TRONGRID_HOST = 'api.trongrid.io'
export const TRON_GAP_MS = 1100
/** An optional free key from the TRON developer portal, kept in the server environment only. Without it the keyless tier is used, which limits requests quickly. */
export const tronHeaders = (): Record<string, string> => {
  const key = (process.env as Record<string, string | undefined>).TRONGRID_API_KEY
  return key ? { 'TRON-PRO-API-KEY': key } : {}
}
const PAGE = 25
const TOKEN_PAGE = 20

/** A TRX amount from a JSON number, exact or refused: above 2^53 sun a JSON number can lose digits. */
export function sun(v: unknown): string | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? String(v) : null
  return rawAmount(v)
}

/** The first record of a TronGrid account answer, or null for an account that was never activated (a real zero). */
export function accountRow(out: unknown): Record<string, unknown> | null {
  if (!isRecord(out) || !Array.isArray(out.data)) throw bad()
  const row: unknown = out.data[0]
  return isRecord(row) ? row : null
}

/**
 * TRON through TronGrid (keyless, spaced calls). TRX balance in sun, TRC-20 balances with their metadata, TRC-10 assets, and the
 * transactions of the account. Addresses are validated (base58check) before they go into a URL; amounts are exact strings.
 */
export function createTronReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  const api = new Caller([TRONGRID_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? TRON_GAP_MS, headers: tronHeaders() })
  const safe = (address: string): string => {
    const a = parseTronAddress(address)
    if (!a) throw new EngineError('invalid_address')
    return a
  }
  const get = (path: string, params: Record<string, string | number> = {}) => {
    const url = new URL(`https://${TRONGRID_HOST}${path}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))
    return api.call(url)
  }

  return {
    async balance(address) {
      const row = accountRow(await get(`/v1/accounts/${safe(address)}`))
      if (!row) return amount('0', net.decimals, net.symbol)
      const raw = row.balance === undefined ? '0' : sun(row.balance)
      if (raw === null) throw bad()
      return amount(raw, net.decimals, net.symbol)
    },

    async tokens(address, cursor): Promise<TokensPage> {
      const a = safe(address)
      const row = accountRow(await get(`/v1/accounts/${a}`))
      const all: Array<{ id: string; raw: string; kind: 'trc20' | 'trc10' }> = []
      if (row) {
        if (Array.isArray(row.trc20)) {
          for (const entry of row.trc20) {
            if (!isRecord(entry)) continue
            for (const [contract, value] of Object.entries(entry)) {
              const raw = rawAmount(value)
              if (parseTronAddress(contract) && raw !== null && raw !== '0') all.push({ id: contract, raw, kind: 'trc20' })
            }
          }
        }
        if (Array.isArray(row.assetV2)) {
          for (const entry of row.assetV2) {
            if (!isRecord(entry)) continue
            const id = str(entry.key)
            const raw = sun(entry.value)
            if (id && /^\d{1,12}$/.test(id) && raw !== null && raw !== '0') all.push({ id, raw, kind: 'trc10' })
          }
        }
      }
      const start = cursor ? Number(decodeCursor(cursor).offset) : 0
      if (!Number.isInteger(start) || start < 0 || start > 100_000) throw new EngineError('invalid_parameter')
      const slice = all.slice(start, start + TOKEN_PAGE)
      // Names and decimals are read from the network in one batch for the TRC-20 contracts of this page, and one call per TRC-10 asset.
      const meta = new Map<string, { symbol: string | null; name: string | null; decimals: number | null }>()
      const trc20 = slice.filter((t) => t.kind === 'trc20').map((t) => t.id)
      if (trc20.length > 0) {
        try {
          const info = await get('/v1/trc20/info', { contract_list: trc20.join(',') })
          if (isRecord(info) && Array.isArray(info.data)) {
            for (const m of info.data) {
              if (!isRecord(m)) continue
              const id = str(m.contract_address)
              const d = integer(m.decimals)
              if (id) meta.set(id, { symbol: str(m.symbol)?.slice(0, 24) ?? null, name: str(m.name)?.slice(0, 48) ?? null, decimals: d !== null && d <= 36 ? d : null })
            }
          }
        } catch {
          // Without metadata the amounts stay raw, with unknown decimals. They are never guessed.
        }
      }
      for (const t of slice.filter((x) => x.kind === 'trc10')) {
        try {
          const info = await get(`/v1/assets/${t.id}`)
          const m = isRecord(info) && Array.isArray(info.data) && isRecord(info.data[0]) ? info.data[0] : null
          if (m) {
            const d = integer(m.precision)
            meta.set(t.id, { symbol: str(m.abbr)?.slice(0, 24) ?? null, name: str(m.name)?.slice(0, 48) ?? null, decimals: d !== null && d <= 36 ? d : null })
          }
        } catch {
          // Same: unknown stays unknown.
        }
      }
      const items: NativeToken[] = slice.map((t) => {
        const m = meta.get(t.id)
        return { id: t.id, symbol: m?.symbol ?? null, name: m?.name ?? (t.kind === 'trc10' ? `TRC-10 #${t.id}` : null), raw: t.raw, decimals: m?.decimals ?? null, explorerUrl: t.kind === 'trc20' ? explorerLink(net, 'address', t.id) : null }
      })
      return { items, nextCursor: start + TOKEN_PAGE < all.length ? encodeCursor({ offset: start + TOKEN_PAGE }) : null }
    },

    async activity(address, cursor): Promise<ActivityPage> {
      const a = safe(address)
      const fingerprint = cursor ? decodeCursor(cursor).next : null
      if (fingerprint !== null && !(typeof fingerprint === 'string' && /^[A-Za-z0-9_=+/-]{8,200}$/.test(fingerprint))) throw new EngineError('invalid_parameter')
      const out = await get(`/v1/accounts/${a}/transactions`, { limit: PAGE, only_confirmed: 'true', order_by: 'block_timestamp,desc', ...(fingerprint ? { fingerprint: String(fingerprint) } : {}) })
      if (!isRecord(out) || !Array.isArray(out.data)) throw bad()
      const items: NativeActivity[] = []
      for (const tx of out.data) {
        if (!isRecord(tx)) continue
        const id = str(tx.txID)
        if (!id || !/^[0-9a-f]{64}$/.test(id)) continue
        const raw = isRecord(tx.raw_data) ? tx.raw_data : null
        const contract = raw && Array.isArray(raw.contract) && isRecord(raw.contract[0]) ? raw.contract[0] : null
        const type = contract ? str(contract.type) : null
        const value = contract && isRecord(contract.parameter) && isRecord(contract.parameter.value) ? contract.parameter.value : null
        const ret = Array.isArray(tx.ret) && isRecord(tx.ret[0]) ? str(tx.ret[0].contractRet) : null
        const ts = integer(tx.block_timestamp)
        const trx = type === 'TransferContract' && value ? sun(value.amount) : null
        const block = integer(tx.blockNumber)
        items.push({
          family: 'tron',
          id,
          kind: 'transaction',
          timestamp: ts ? new Date(ts).toISOString() : null,
          status: ret === 'SUCCESS' ? 'success' : ret ? 'failed' : 'unknown',
          from: value ? tronFromHex(str(value.owner_address)) : null,
          to: value ? tronFromHex(str(value.to_address) ?? str(value.contract_address)) : null,
          value: trx === null ? null : amount(trx, net.decimals, net.symbol),
          method: type ? type.replace(/Contract$/, '') : null,
          position: block === null ? null : { label: 'block', value: block },
          explorerUrl: explorerLink(net, 'tx', id),
        })
      }
      const next = isRecord(out.meta) ? str(out.meta.fingerprint) : null
      return { items, nextCursor: next ? encodeCursor({ next }) : null, coverage: 'Transactions started by or sent to the account, newest first, from TronGrid. TRC-20 transfers received by the account are not listed here.' }
    },
  }
}
