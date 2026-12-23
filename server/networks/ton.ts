import { EngineError } from '../engine/errors.js'
import { explorerLink, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeToken } from '../../src/shared/networkData.js'
import { friendlyTon, parseTonAccount, parseTonAddress, rawTon } from '../../src/shared/ton.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, iso, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'

export const TONAPI_HOST = 'tonapi.io'
export const TONCENTER_HOST = 'toncenter.com'
const PAGE = 25
/** The keyless services answer about one request per second. Every call of a reading waits its turn. */
export const GAP_MS = 1100

/** A number from a JSON field that may be a string or a safe integer, as an exact decimal string; null when it could be inexact. */
function exact(v: unknown): string | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? String(v) : null
  return rawAmount(v)
}

/** A raw TON address (0:hex) as the friendly form, or null. */
export const friendlyOf = (value: unknown): string | null => {
  const a = typeof value === 'string' ? parseTonAccount(value) : null
  return a ? friendlyTon(a) : null
}

/**
 * TON through TonAPI (keyless). The account, its jettons with their own metadata, and its events. Values are checked before
 * they go into a URL (the address is a validated 48-character friendly form), amounts are exact strings, and a jetton that the
 * service flags as scam is left out. A balance too large to be exact in JSON is read again from TON Center, which sends strings.
 */
export function createTonReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  const api = new Caller([TONAPI_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? GAP_MS })
  const center = new Caller([TONCENTER_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? GAP_MS })
  const safe = (address: string): string => {
    const a = parseTonAddress(address)
    if (!a) throw new EngineError('invalid_address')
    return a
  }
  const get = (path: string, params: Record<string, string | number> = {}) => {
    const url = new URL(`https://${TONAPI_HOST}/v2${path}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v))
    return api.call(url)
  }

  return {
    async balance(address) {
      const a = safe(address)
      const out = await get(`/accounts/${a}`)
      if (!isRecord(out)) throw bad()
      let raw = exact(out.balance)
      if (raw === null && typeof out.balance === 'number') {
        const c = await center.call(new URL(`https://${TONCENTER_HOST}/api/v3/account?address=${a}`))
        raw = isRecord(c) ? rawAmount(c.balance) : null
      }
      if (raw === null) throw bad()
      return amount(raw, net.decimals, net.symbol)
    },

    async tokens(address) {
      const a = safe(address)
      const out = await get(`/accounts/${a}/jettons`, { currencies: 'usd' })
      if (!isRecord(out) || !Array.isArray(out.balances)) throw bad()
      const items: NativeToken[] = []
      for (const row of out.balances) {
        if (!isRecord(row) || !isRecord(row.jetton)) continue
        const j = row.jetton
        const id = str(j.address)
        const raw = rawAmount(row.balance)
        const decimals = integer(j.decimals)
        // A jetton the service has flagged as scam is not shown, and never priced. Others stay, priced only when verified.
        if (!id || !parseTonAccount(id) || raw === null || raw === '0' || j.verification === 'blacklist') continue
        items.push({ id, symbol: str(j.symbol)?.slice(0, 24) ?? null, name: str(j.name)?.slice(0, 48) ?? null, raw, decimals: decimals !== null && decimals <= 36 ? decimals : null, explorerUrl: explorerLink(net, 'address', friendlyOf(id) ?? '') })
      }
      return { items, nextCursor: null }
    },

    async activity(address, cursor): Promise<ActivityPage> {
      const a = safe(address)
      const before = cursor ? decodeCursor(cursor).before : null
      if (before !== null && !(typeof before === 'number' && Number.isSafeInteger(before) && before > 0) && !(typeof before === 'string' && /^\d{1,20}$/.test(before))) throw new EngineError('invalid_parameter')
      const out = await get(`/accounts/${a}/events`, { limit: PAGE, ...(before ? { before_lt: String(before) } : {}) })
      if (!isRecord(out) || !Array.isArray(out.events)) throw bad()
      const items: NativeActivity[] = []
      for (const ev of out.events) {
        if (!isRecord(ev)) continue
        const id = str(ev.event_id)
        if (!id || !/^[0-9a-f]{64}$/.test(id) || ev.is_scam === true) continue
        const actions = Array.isArray(ev.actions) ? ev.actions.filter(isRecord) : []
        const main = actions.find((x) => x.type === 'TonTransfer' || x.type === 'JettonTransfer' || x.type === 'NftItemTransfer') ?? actions[0]
        const type = main ? str(main.type) : null
        const detail = main && type && isRecord(main[type]) ? main[type] : null
        const from = detail && isRecord(detail.sender) ? friendlyOf(str(detail.sender.address)) : null
        const to = detail && isRecord(detail.recipient) ? friendlyOf(str(detail.recipient.address)) : null
        const ton = type === 'TonTransfer' && detail ? exact(detail.amount) : null
        items.push({
          family: 'ton',
          id,
          kind: 'transaction',
          timestamp: iso(integer(ev.timestamp)),
          status: actions.some((x) => x.status === 'failed') ? 'failed' : ev.in_progress === true ? 'unknown' : 'success',
          from,
          to,
          value: ton === null ? null : amount(ton, net.decimals, net.symbol),
          method: type,
          position: null,
          explorerUrl: explorerLink(net, 'tx', id),
        })
      }
      const next = integer(out.next_from)
      return { items, nextCursor: next && next > 0 && out.events.length > 0 ? encodeCursor({ before: next }) : null, coverage: 'Events of the account, newest first, as TonAPI describes them. Events the service flags as scam are left out. Token amounts of jetton transfers are not shown here.' }
    },
  }
}

/** The raw form of a friendly address, used where TonAPI asks for token addresses. */
export const rawOf = (friendly: string): string | null => {
  const a = parseTonAccount(friendly)
  return a ? rawTon(a) : null
}
