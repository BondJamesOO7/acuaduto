import { EngineError } from '../engine/errors.js'
import { explorerLink, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeToken, TokensPage } from '../../src/shared/networkData.js'
import { parseNearAccount } from '../../src/shared/near.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'

/** Two public RPCs: FastNEAR's first, the foundation's as the fallback. The foundation's one throttles bursts quickly (HTTP 429, seen on 2026-12-23). */
export const NEAR_RPC_HOSTS = ['rpc.mainnet.fastnear.com', 'rpc.mainnet.near.org'] as const
export const FASTNEAR_HOST = 'api.fastnear.com'
export const NEARBLOCKS_HOST = 'api.nearblocks.io'
const PAGE = 25
const TOKEN_PAGE = 15

export interface NearCallers {
  rpc: Caller
  fast: Caller
  blocks: Caller
}
export const nearCallers = (deps: ReaderDeps): NearCallers => ({
  rpc: new Caller([...NEAR_RPC_HOSTS], deps, { concurrency: 2, minGapMs: deps.paceMs ?? 150 }),
  fast: new Caller([FASTNEAR_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? 250 }),
  blocks: new Caller([NEARBLOCKS_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? 1000 }),
})

/** One JSON-RPC call, to the first public RPC that answers: a throttled or failing one hands over to the next. */
export async function nearRpc(rpc: Caller, body: unknown): Promise<unknown> {
  let last: unknown = null
  for (const host of NEAR_RPC_HOSTS) {
    try {
      return await rpc.call(new URL(`https://${host}`), body)
    } catch (e) {
      last = e
      if (!(e instanceof EngineError) || !['provider_rate_limited', 'provider_unavailable', 'provider_timeout'].includes(e.code)) throw e
    }
  }
  throw last
}

/** A view call to a contract through the RPC. The result is JSON the contract returns; any error of the call is an error here. */
export async function nearView(rpc: Caller, contract: string, method: string, args: Record<string, unknown>): Promise<unknown> {
  const out = await nearRpc(rpc, {
    jsonrpc: '2.0',
    id: 1,
    method: 'query',
    params: { request_type: 'call_function', finality: 'final', account_id: contract, method_name: method, args_base64: Buffer.from(JSON.stringify(args)).toString('base64') },
  })
  if (!isRecord(out) || out.error || !isRecord(out.result) || out.result.error !== undefined || !Array.isArray(out.result.result)) throw bad()
  try {
    return JSON.parse(Buffer.from(Uint8Array.from(out.result.result as number[])).toString('utf8')) as unknown
  } catch {
    throw bad()
  }
}

/**
 * NEAR from three public sources, each for what it is good at: the RPC for the balance and for the contracts' own metadata, FastNEAR's
 * account index for which fungible tokens and staking pools an account touches, and NearBlocks for the transaction list. Amounts are
 * exact yoctoNEAR strings (24 decimals). A token without metadata keeps unknown decimals.
 */
export function createNearReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  const { rpc, fast, blocks } = nearCallers(deps)
  const safe = (address: string): string => {
    const a = parseNearAccount(address)
    if (!a) throw new EngineError('invalid_address')
    return a
  }

  return {
    async balance(address) {
      const a = safe(address)
      const out = await nearRpc(rpc, { jsonrpc: '2.0', id: 1, method: 'query', params: { request_type: 'view_account', finality: 'final', account_id: a } })
      if (!isRecord(out)) throw bad()
      // An account that does not exist holds nothing: that is the network saying so, not a failure.
      if (isRecord(out.error) && isRecord(out.error.cause) && out.error.cause.name === 'UNKNOWN_ACCOUNT') return amount('0', net.decimals, net.symbol)
      const raw = isRecord(out.result) ? rawAmount(out.result.amount) : null
      if (raw === null) throw bad()
      return amount(raw, net.decimals, net.symbol)
    },

    async tokens(address, cursor): Promise<TokensPage> {
      const a = safe(address)
      const out = await fast.call(new URL(`https://${FASTNEAR_HOST}/v1/account/${a}/ft`))
      if (!isRecord(out) || !Array.isArray(out.tokens)) throw bad()
      const all: Array<{ id: string; raw: string }> = []
      for (const t of out.tokens) {
        if (!isRecord(t)) continue
        const id = str(t.contract_id)
        const raw = rawAmount(t.balance)
        if (id && parseNearAccount(id) && raw !== null && raw !== '0') all.push({ id, raw })
      }
      const start = cursor ? Number(decodeCursor(cursor).offset) : 0
      if (!Number.isInteger(start) || start < 0 || start > 100_000) throw new EngineError('invalid_parameter')
      const slice = all.slice(start, start + TOKEN_PAGE)
      const items: NativeToken[] = []
      for (const t of slice) {
        let symbol: string | null = null
        let name: string | null = null
        let decimals: number | null = null
        try {
          const m = await nearView(rpc, t.id, 'ft_metadata', {})
          if (isRecord(m)) {
            symbol = str(m.symbol)?.slice(0, 24) ?? null
            name = str(m.name)?.slice(0, 48) ?? null
            const d = integer(m.decimals)
            decimals = d !== null && d <= 36 ? d : null
          }
        } catch {
          // A contract that does not answer leaves its token with unknown decimals. They are never guessed.
        }
        items.push({ id: t.id, symbol, name, raw: t.raw, decimals, explorerUrl: explorerLink(net, 'address', t.id) })
      }
      return { items, nextCursor: start + TOKEN_PAGE < all.length ? encodeCursor({ offset: start + TOKEN_PAGE }) : null }
    },

    async activity(address, cursor): Promise<ActivityPage> {
      const a = safe(address)
      const page = cursor ? Number(decodeCursor(cursor).page) : 1
      if (!Number.isInteger(page) || page < 1 || page > 1000) throw new EngineError('invalid_parameter')
      const url = new URL(`https://${NEARBLOCKS_HOST}/v1/account/${a}/txns-only`)
      url.searchParams.set('page', String(page))
      url.searchParams.set('per_page', String(PAGE))
      const out = await blocks.call(url)
      if (!isRecord(out) || !Array.isArray(out.txns)) throw bad()
      const items: NativeActivity[] = []
      for (const tx of out.txns) {
        if (!isRecord(tx)) continue
        const id = str(tx.transaction_hash)
        if (!id || !/^[1-9A-HJ-NP-Za-km-z]{43,44}$/.test(id)) continue
        const action = Array.isArray(tx.actions) && isRecord(tx.actions[0]) ? tx.actions[0] : null
        const ns = typeof tx.block_timestamp === 'string' && /^\d{16,20}$/.test(tx.block_timestamp) ? Number(BigInt(tx.block_timestamp) / 1_000_000n) : null
        const deposit = action && typeof action.deposit === 'string' && /^\d{1,40}$/.test(action.deposit) && action.deposit !== '0' ? action.deposit : null
        const outcomes = isRecord(tx.outcomes) ? tx.outcomes.status : null
        const block = isRecord(tx.block) ? integer(tx.block.block_height) : null
        items.push({
          family: 'near',
          id,
          kind: 'transaction',
          timestamp: ns ? new Date(ns).toISOString() : null,
          status: outcomes === true ? 'success' : outcomes === false ? 'failed' : 'unknown',
          from: str(tx.signer_account_id),
          to: str(tx.receiver_account_id),
          value: deposit ? amount(deposit, net.decimals, net.symbol) : null,
          method: action ? (str(action.method) ?? str(action.action)) : null,
          position: block === null ? null : { label: 'block height', value: block },
          explorerUrl: explorerLink(net, 'tx', id),
        })
      }
      return { items, nextCursor: out.txns.length >= PAGE ? encodeCursor({ page: page + 1 }) : null, coverage: 'Transactions signed by or sent to the account, newest first, from NearBlocks. Token transfers made by contracts are not listed separately.' }
    },
  }
}
