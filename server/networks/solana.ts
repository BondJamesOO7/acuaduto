import { EngineError } from '../engine/errors.js'
import { explorerLink, parseSolanaAddress, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeToken } from '../../src/shared/networkData.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, iso, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'

const HOST = 'api.mainnet-beta.solana.com'
const TOKEN_PROGRAMS = ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'] as const
const PAGE = 25
const MAX_TOKENS = 50

/** Solana: native accounts and signatures. Nothing is converted to the EVM model. */
export function createSolanaReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  const caller = new Caller([HOST], deps, { concurrency: 2 })
  async function rpc(method: string, params: unknown[]): Promise<unknown> {
    const out = await caller.call(new URL(`https://${HOST}`), { jsonrpc: '2.0', id: 1, method, params })
    if (!isRecord(out) || out.error !== undefined) throw bad()
    return out.result
  }

  return {
    async balance(address) {
      const result = await rpc('getBalance', [address])
      const raw = isRecord(result) ? rawAmount(result.value) : null
      if (raw === null) throw bad()
      return amount(raw, net.decimals, net.symbol)
    },

    async tokens(address) {
      const out = await Promise.all(TOKEN_PROGRAMS.map((programId) => rpc('getTokenAccountsByOwner', [address, { programId }, { encoding: 'jsonParsed' }])))
      const items: NativeToken[] = []
      for (const result of out) {
        const list = isRecord(result) && Array.isArray(result.value) ? result.value : null
        if (!list) throw bad()
        for (const row of list) {
          const info = isRecord(row) && isRecord(row.account) && isRecord(row.account.data) && isRecord(row.account.data.parsed) && isRecord(row.account.data.parsed.info) ? row.account.data.parsed.info : null
          const mint = info ? str(info.mint) : null
          const t = info && isRecord(info.tokenAmount) ? info.tokenAmount : null
          const raw = t ? rawAmount(t.amount) : null
          if (!mint || !parseSolanaAddress(mint) || raw === null || raw === '0') continue
          items.push({ id: mint, symbol: null, name: null, raw, decimals: t ? integer(t.decimals) : null, explorerUrl: explorerLink(net, 'address', mint) })
        }
      }
      return { items: items.slice(0, MAX_TOKENS), nextCursor: null }
    },

    async activity(address, cursor): Promise<ActivityPage> {
      const before = cursor ? String(decodeCursor(cursor).before ?? '') : null
      if (before !== null && !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(before)) throw new EngineError('invalid_parameter')
      const result = await rpc('getSignaturesForAddress', [address, { limit: PAGE, ...(before ? { before } : {}) }])
      if (!Array.isArray(result)) throw bad()
      const items: NativeActivity[] = []
      for (const row of result) {
        if (!isRecord(row)) continue
        const signature = str(row.signature)
        if (!signature || !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(signature)) continue
        const slot = integer(row.slot)
        items.push({
          family: 'solana',
          id: signature,
          kind: 'transaction',
          timestamp: iso(integer(row.blockTime)),
          status: row.err === null ? 'success' : 'failed',
          from: null,
          to: null,
          value: null,
          method: null,
          position: slot === null ? null : { label: 'slot', value: slot },
          explorerUrl: explorerLink(net, 'tx', signature),
        })
      }
      const last = items[items.length - 1]
      return { items, nextCursor: items.length === PAGE && last ? encodeCursor({ before: last.id }) : null, coverage: 'Signatures that involve the account, newest first, with time and result. The transactions are not decoded.' }
    },
  }
}
