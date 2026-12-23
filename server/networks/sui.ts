import { EngineError } from '../engine/errors.js'
import { explorerLink, type NetworkDef } from '../../src/shared/networks.js'
import type { ActivityPage, NativeActivity, NativeToken } from '../../src/shared/networkData.js'
import { Caller, amount, bad, decodeCursor, encodeCursor, integer, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import type { NetworkReader } from './types.js'
import { interpretSui, isSuiCoin, type SuiCoinInfo, type SuiRawCommand, type SuiRawTx } from '../../src/shared/sui.js'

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
      const found: Array<{ type: string; raw: string }> = []
      for (const n of nodes) {
        const type = isRecord(n) && isRecord(n.coinType) ? str(n.coinType.repr) : null
        const raw = isRecord(n) ? rawAmount(n.totalBalance) : null
        if (!type || raw === null || raw === '0' || !/^0x[0-9a-fA-F]+::[\w]+::[\w]+$/.test(type)) continue
        found.push({ type, raw })
      }
      // Every coin carries its own decimals in its metadata. SUI has 9; the others are read, never assumed. Without metadata the
      // amount stays raw and says its units are unknown.
      const meta = await tokenMeta(found.map((f) => f.type).filter((c) => !isSuiCoin(c)))
      const items: NativeToken[] = found.map(({ type, raw }) => {
        const isSui = isSuiCoin(type)
        const m = meta[type]
        return { id: type, symbol: isSui ? net.symbol : (m?.symbol ?? type.split('::')[2] ?? null), name: isSui ? 'Sui' : (m?.name ?? null), raw, decimals: isSui ? net.decimals : (m?.decimals ?? null), explorerUrl: null }
      })
      return { items, nextCursor: null }
    },

    async activity(address, cursor): Promise<ActivityPage> {
      const before = cursor ? String(decodeCursor(cursor).before ?? '') : null
      if (before !== null && !/^[A-Za-z0-9_=-]{8,200}$/.test(before)) throw new EngineError('invalid_parameter')
      const a = await query(
        `{ address(address: "${safe(address)}") { transactions(last: ${PAGE}, relation: AFFECTED${before ? `, before: "${before}"` : ''}) { pageInfo { hasPreviousPage startCursor } nodes { digest sender { address } ` +
          `kind { __typename ... on ProgrammableTransaction { commands(first: ${COMMANDS}) { pageInfo { hasNextPage } nodes { __typename ... on MoveCallCommand { function { name module { name package { address } } } } } } } } ` +
          `effects { status timestamp checkpoint { sequenceNumber } executionError { message } gasEffects { gasSummary { computationCost storageCost storageRebate } } balanceChanges(first: ${CHANGES}) { pageInfo { hasNextPage } nodes { owner { address } coinType { repr } amount } } } } } } }`,
      )
      const t = isRecord(a.transactions) ? a.transactions : null
      if (!t || !Array.isArray(t.nodes) || !isRecord(t.pageInfo)) throw bad()
      const parsed: Array<{ raw: SuiRawTx; timestamp: string | null; seq: number | null }> = []
      for (const n of t.nodes) {
        const raw = parseTx(n)
        if (raw) parsed.push(raw)
      }
      const coins = await coinInfo(parsed.flatMap((p) => p.raw.balanceChanges.filter((b) => b.owner.toLowerCase() === address).map((b) => b.coinType)))
      const items: NativeActivity[] = parsed.map(({ raw, timestamp, seq }) => ({
        family: 'sui',
        id: raw.digest,
        kind: 'transaction',
        timestamp,
        status: raw.status,
        from: raw.sender,
        to: null,
        value: null,
        method: null,
        position: seq === null ? null : { label: 'checkpoint', value: seq },
        explorerUrl: explorerLink(net, 'tx', raw.digest),
        sui: interpretSui(raw, address, coins),
      }))
      // The service returns a page oldest first; the list is shown newest first.
      items.sort((x, y) => (y.timestamp ?? '').localeCompare(x.timestamp ?? ''))
      const start = str(t.pageInfo.startCursor)
      return { items, nextCursor: t.pageInfo.hasPreviousPage === true && start ? encodeCursor({ before: start }) : null, coverage: 'Transactions that affect the address, newest first, with time, result, the calls made, the balance changes of this address and the gas, read by rules.' }
    },
  }

  /** Decimals, symbol and name of coins, from their on-chain metadata, in batches. A failed lookup leaves a coin out. */
  async function tokenMeta(types: string[]): Promise<Record<string, { decimals: number | null; symbol: string | null; name: string | null }>> {
    const wanted = [...new Set(types)].filter((c) => COIN_TYPE.test(c)).slice(0, 50)
    const out: Record<string, { decimals: number | null; symbol: string | null; name: string | null }> = {}
    const todo = wanted.filter((c) => {
      const known = metaCache.get(c)
      if (known) out[c] = known
      return !known
    })
    for (let i = 0; i < todo.length; i += 15) {
      const batch = todo.slice(i, i + 15)
      try {
        const body = `{ ${batch.map((c, k) => `c${k}: coinMetadata(coinType: "${c}") { decimals symbol name }`).join(' ')} }`
        const res = await caller.call(new URL(`https://${HOST}/graphql`), { query: body })
        if (!isRecord(res) || !isRecord(res.data)) continue
        batch.forEach((c, k) => {
          const m = (res.data as Record<string, unknown>)[`c${k}`]
          if (!isRecord(m)) return
          const d = integer(m.decimals)
          const info = { decimals: d !== null && d >= 0 && d <= 36 ? d : null, symbol: str(m.symbol)?.slice(0, 24) ?? null, name: str(m.name)?.slice(0, 48) ?? null }
          metaCache.set(c, info)
          out[c] = info
        })
      } catch {
        // The metadata only adds decimals and names.
      }
    }
    return out
  }

  /** Coin symbols and decimals are claims made by the coin's creator. A failed lookup leaves them out; nothing else depends on it. */
  async function coinInfo(types: string[]): Promise<Record<string, SuiCoinInfo>> {
    const wanted = [...new Set(types)].filter((c) => !isSuiCoin(c) && COIN_TYPE.test(c)).slice(0, 8)
    const out: Record<string, SuiCoinInfo> = {}
    const missing = wanted.filter((c) => {
      const known = coinCache.get(c)
      if (known) out[c] = known
      return !known
    })
    if (missing.length === 0) return out
    try {
      const body = `{ ${missing.map((c, i) => `c${i}: coinMetadata(coinType: "${c}") { decimals symbol }`).join(' ')} }`
      const res = await caller.call(new URL(`https://${HOST}/graphql`), { query: body })
      if (!isRecord(res) || !isRecord(res.data)) return out
      missing.forEach((c, i) => {
        const m = (res.data as Record<string, unknown>)[`c${i}`]
        if (!isRecord(m)) return
        const decimals = integer(m.decimals)
        const info: SuiCoinInfo = { decimals: decimals !== null && decimals >= 0 && decimals <= 36 ? decimals : null, symbol: str(m.symbol)?.slice(0, 24) ?? null }
        coinCache.set(c, info)
        out[c] = info
      })
    } catch {
      // The metadata only adds names and decimals. Without it the amounts stay in raw units.
    }
    return out
  }
}

const COMMANDS = 12
const CHANGES = 20
const COIN_TYPE = /^0x[0-9a-fA-F]{1,64}::[A-Za-z_][A-Za-z0-9_]{0,63}::[A-Za-z_][A-Za-z0-9_]{0,63}$/
const coinCache = new Map<string, SuiCoinInfo>()
const metaCache = new Map<string, { decimals: number | null; symbol: string | null; name: string | null }>()

function parseTx(n: unknown): { raw: SuiRawTx; timestamp: string | null; seq: number | null } | null {
  if (!isRecord(n)) return null
  const digest = str(n.digest)
  if (!digest || !/^[1-9A-HJ-NP-Za-km-z]{32,50}$/.test(digest)) return null
  const eff = isRecord(n.effects) ? n.effects : null
  const kindObj = isRecord(n.kind) ? n.kind : null
  const cmds = kindObj && isRecord(kindObj.commands) ? kindObj.commands : null
  const commands: SuiRawCommand[] = []
  for (const c of cmds && Array.isArray(cmds.nodes) ? cmds.nodes : []) {
    if (!isRecord(c)) continue
    const fn = isRecord(c.function) ? c.function : null
    const mod = fn && isRecord(fn.module) ? fn.module : null
    const pkg = mod && isRecord(mod.package) ? str(mod.package.address) : null
    const call = fn && mod && pkg && str(fn.name) && str(mod.name) ? { package: pkg, module: str(mod.name) as string, function: str(fn.name) as string } : null
    commands.push({ kind: (str(c.__typename) ?? 'Unknown').replace(/Command$/, ''), call })
  }
  const summary = eff && isRecord(eff.gasEffects) && isRecord(eff.gasEffects.gasSummary) ? eff.gasEffects.gasSummary : null
  const g = summary ? { computation: rawAmount(summary.computationCost), storage: rawAmount(summary.storageCost), rebate: rawAmount(summary.storageRebate) } : null
  const bc = eff && isRecord(eff.balanceChanges) ? eff.balanceChanges : null
  const changes: SuiRawTx['balanceChanges'] = []
  for (const b of bc && Array.isArray(bc.nodes) ? bc.nodes : []) {
    if (!isRecord(b) || !isRecord(b.owner) || !isRecord(b.coinType)) continue
    const owner = str(b.owner.address)
    const coinType = str(b.coinType.repr)
    const amountText = typeof b.amount === 'string' ? b.amount : null
    if (owner && coinType && amountText && /^-?\d{1,40}$/.test(amountText) && COIN_TYPE.test(coinType)) changes.push({ owner, coinType, amount: amountText })
  }
  const err = eff && isRecord(eff.executionError) ? str(eff.executionError.message) : null
  const seq = eff && isRecord(eff.checkpoint) ? integer(eff.checkpoint.sequenceNumber) : null
  const raw: SuiRawTx = {
    digest,
    sender: isRecord(n.sender) ? str(n.sender.address) : null,
    kind: kindObj ? (str(kindObj.__typename) ?? 'Unknown') : 'Unknown',
    commands,
    commandsTruncated: !!cmds && isRecord(cmds.pageInfo) && cmds.pageInfo.hasNextPage === true,
    status: eff?.status === 'SUCCESS' ? 'success' : eff?.status === 'FAILURE' ? 'failed' : 'unknown',
    errorMessage: err,
    gas: g && g.computation !== null && g.storage !== null && g.rebate !== null ? { computation: g.computation, storage: g.storage, rebate: g.rebate } : null,
    balanceChanges: changes,
    balanceChangesTruncated: !!bc && isRecord(bc.pageInfo) && bc.pageInfo.hasNextPage === true,
  }
  return { raw, timestamp: eff ? str(eff.timestamp) : null, seq }
}
