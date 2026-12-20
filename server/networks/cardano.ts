import { EngineError } from '../engine/errors.js'
import { explorerLink, isCardanoStake, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeToken } from '../../src/shared/networkData.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, iso, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'

const HOST = 'api.koios.rest'
const PAGE = 25
const MAX_TOKENS = 50

const asciiName = (hex: string | null): string | null => {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(hex) || hex.length === 0) return null
  const text = Buffer.from(hex, 'hex').toString('utf8')
  return /^[\x20-\x7e]{1,64}$/.test(text) ? text : null
}

/**
 * Cardano through the Koios public API. Balances are the sum of the UTxOs at the address; the transactions are listed by hash with
 * their block and time, and are not turned into transfers: a Cardano transaction consumes and creates UTxOs.
 */
export function createCardanoReader(net: NetworkDef, deps: ReaderDeps): NetworkReader {
  const caller = new Caller([HOST], deps, { concurrency: 2 })
  const post = (path: string, body: unknown) => caller.call(new URL(`https://${HOST}/api/v1/${path}`), body)

  async function info(address: string): Promise<Record<string, unknown> | null> {
    const out = await post('address_info', { _addresses: [address] })
    if (!Array.isArray(out)) throw bad()
    // An address the network has never seen answers an empty list. For a valid address that is a balance of zero.
    const first: unknown = out[0]
    return isRecord(first) ? first : null
  }

  return {
    async balance(address) {
      if (isCardanoStake(address)) {
        // The UTxO total of the stake account (every address of the stake key). Rewards available are a separate position.
        const out = await post('account_info', { _stake_addresses: [address] })
        if (!Array.isArray(out)) throw bad()
        const acct: unknown = out[0]
        const raw = isRecord(acct) ? rawAmount(acct.utxo) : '0'
        if (raw === null) throw bad()
        return amount(raw, net.decimals, net.symbol)
      }
      const row = await info(address)
      const raw = row ? rawAmount(row.balance) : '0'
      if (raw === null) throw bad()
      return amount(raw, net.decimals, net.symbol)
    },

    async tokens(address) {
      const totals = new Map<string, NativeToken>()
      const add = (list: unknown) => {
        for (const a of Array.isArray(list) ? list : []) {
          if (!isRecord(a)) continue
          const policy = str(a.policy_id)
          const name = str(a.asset_name) ?? ''
          const quantity = rawAmount(a.quantity)
          if (!policy || !/^[0-9a-f]{56}$/i.test(policy) || quantity === null) continue
          const id = `${policy}${name}`
          const prev = totals.get(id)
          totals.set(id, { id, symbol: asciiName(name), name: null, raw: (BigInt(prev?.raw ?? '0') + BigInt(quantity)).toString(), decimals: integer(a.decimals), explorerUrl: null })
        }
      }
      if (isCardanoStake(address)) {
        // A stake address stands for every address of its stake key: the assets are those of the whole stake account.
        const out = await post('account_assets', { _stake_addresses: [address] })
        if (!Array.isArray(out)) throw bad()
        for (const row of out) if (isRecord(row)) add(row.asset_list)
      } else {
        const row = await info(address)
        for (const utxo of row && Array.isArray(row.utxo_set) ? row.utxo_set : []) if (isRecord(utxo)) add(utxo.asset_list)
      }
      return { items: [...totals.values()].slice(0, MAX_TOKENS), nextCursor: null }
    },

    async activity(address, cursor): Promise<ActivityPage> {
      const offset = cursor ? Number(decodeCursor(cursor).offset) : 0
      if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new EngineError('invalid_parameter')
      const out = isCardanoStake(address)
        ? await caller.call(new URL(`https://${HOST}/api/v1/account_txs?_stake_address=${address}&_after_block_height=0&order=block_height.desc&limit=${PAGE + 1}&offset=${offset}`))
        : await post(`address_txs?order=block_height.desc&limit=${PAGE + 1}&offset=${offset}`, { _addresses: [address], _after_block_height: 0 })
      if (!Array.isArray(out)) throw bad()
      const items: NativeActivity[] = []
      for (const row of out.slice(0, PAGE)) {
        if (!isRecord(row)) continue
        const hash = str(row.tx_hash)
        if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) continue
        const height = integer(row.block_height)
        items.push({
          family: 'cardano',
          id: hash,
          kind: 'transaction',
          timestamp: iso(integer(row.block_time)),
          // A transaction in a block was valid when it was included.
          status: 'success',
          from: null,
          to: null,
          value: null,
          method: null,
          position: height === null ? null : { label: 'block height', value: height },
          explorerUrl: explorerLink(net, 'tx', hash),
        })
      }
      return { items, nextCursor: out.length > PAGE ? encodeCursor({ offset: offset + PAGE }) : null, coverage: 'Transactions that involve the address, newest first, with block and time. They are not decoded into transfers.' }
    },
  }
}
