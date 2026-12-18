import { EngineError } from '../engine/errors.js'
import { explorerLink, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeToken } from '../../src/shared/networkData.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'

const HOST = 'graphql.mainnet.sui.io'
const PAGE = 25
const SUI_TYPE = '0x2::sui::SUI'

/**
 * Sui through the public GraphQL service. The older public JSON-RPC was checked and answers "deprecated", so it is not used.
 * Values put in a query are validated first (a 32-byte address, a cursor made of base64url characters), never copied raw.
 */
export function createSuiReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  const caller = new Caller([HOST], deps, { concurrency: 2 })
  async function query(text: string): Promise<Record<string, unknown>> {
    const out = await caller.call(new URL(`https://${HOST}/graphql`), { query: text })
    if (!isRecord(out) || out.errors !== undefined || !isRecord(out.data) || !isRecord(out.data.address)) throw bad()
    return out.data.address
  }
  const safe = (address: string): string => {
    if (!/^0x[0-9a-f]{64}$/.test(address)) throw new EngineError('invalid_address')
    return address
  }

  return {
    async balance(address) {
      const a = await query(`{ address(address: "${safe(address)}") { balance(coinType: "${SUI_TYPE}") { totalBalance } } }`)
      const raw = isRecord(a.balance) ? rawAmount(a.balance.totalBalance) : null
      if (raw === null) throw bad()
      return amount(raw, net.decimals, net.symbol)
    },

    async tokens(address) {
      const a = await query(`{ address(address: "${safe(address)}") { balances(first: 50) { nodes { coinType { repr } totalBalance } } } }`)
      const nodes = isRecord(a.balances) && Array.isArray(a.balances.nodes) ? a.balances.nodes : null
      if (!nodes) throw bad()
      const items: NativeToken[] = []
      for (const n of nodes) {
        const type = isRecord(n) && isRecord(n.coinType) ? str(n.coinType.repr) : null
        const raw = isRecord(n) ? rawAmount(n.totalBalance) : null
        if (!type || raw === null || raw === '0' || !/^0x[0-9a-fA-F]+::[\w]+::[\w]+$/.test(type)) continue
        items.push({ id: type, symbol: type.split('::')[2] ?? null, name: null, raw, decimals: type.endsWith('::sui::SUI') ? net.decimals : null, explorerUrl: null })
      }
      return { items, nextCursor: null }
    },

    async activity(address, cursor): Promise<ActivityPage> {
      const before = cursor ? String(decodeCursor(cursor).before ?? '') : null
      if (before !== null && !/^[A-Za-z0-9_=-]{8,200}$/.test(before)) throw new EngineError('invalid_parameter')
      const a = await query(
        `{ address(address: "${safe(address)}") { transactions(last: ${PAGE}, relation: AFFECTED${before ? `, before: "${before}"` : ''}) { pageInfo { hasPreviousPage startCursor } nodes { digest sender { address } effects { status timestamp checkpoint { sequenceNumber } } } } } }`,
      )
      const t = isRecord(a.transactions) ? a.transactions : null
      if (!t || !Array.isArray(t.nodes) || !isRecord(t.pageInfo)) throw bad()
      const items: NativeActivity[] = []
      for (const n of t.nodes) {
        if (!isRecord(n)) continue
        const digest = str(n.digest)
        if (!digest || !/^[1-9A-HJ-NP-Za-km-z]{32,50}$/.test(digest)) continue
        const eff = isRecord(n.effects) ? n.effects : null
        const seq = eff && isRecord(eff.checkpoint) ? integer(eff.checkpoint.sequenceNumber) : null
        items.push({
          family: 'sui',
          id: digest,
          kind: 'transaction',
          timestamp: eff ? str(eff.timestamp) : null,
          status: eff?.status === 'SUCCESS' ? 'success' : eff?.status === 'FAILURE' ? 'failed' : 'unknown',
          from: isRecord(n.sender) ? str(n.sender.address) : null,
          to: null,
          value: null,
          method: null,
          position: seq === null ? null : { label: 'checkpoint', value: seq },
          explorerUrl: explorerLink(net, 'tx', digest),
        })
      }
      // The service returns a page oldest first; the list is shown newest first.
      items.sort((x, y) => (y.timestamp ?? '').localeCompare(x.timestamp ?? ''))
      const start = str(t.pageInfo.startCursor)
      return { items, nextCursor: t.pageInfo.hasPreviousPage === true && start ? encodeCursor({ before: start }) : null, coverage: 'Transactions that affect the address, newest first, with time and result. The transactions are not decoded.' }
    },
  }
}
