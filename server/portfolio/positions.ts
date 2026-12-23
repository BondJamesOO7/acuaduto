import { EngineError } from '../engine/errors.js'
import { Caller, bad, integer, isRecord, rawAmount, str, type ReaderDeps } from '../networks/common.js'
import { GAP_MS, TONAPI_HOST } from '../networks/ton.js'
import { TRONGRID_HOST, TRON_GAP_MS, accountRow, sun, tronHeaders } from '../networks/tron.js'
import { parseTronAddress } from '../../src/shared/tron.js'
import { parseNearAccount } from '../../src/shared/near.js'
import { FASTNEAR_HOST, nearCallers, nearView } from '../networks/near.js'
import { parseTonAddress } from '../../src/shared/ton.js'
import type { NSection } from '../../src/shared/networkData.js'
import type { Position, PositionKind, PositionResource, PositionsData, PositionsResponse } from '../../src/shared/portfolioData.js'
import { isCardanoStake, type NetworkDef } from '../../src/shared/networks.js'

const HL = new URL('https://api.hyperliquid.xyz/info')
const SUI = new URL('https://graphql.mainnet.sui.io/graphql')
const KOIOS = 'https://api.koios.rest/api/v1'
const DAY = 86_400_000

/** A decimal text such as "10021.89221627" as an exact integer in the smallest unit, or null. Never goes through a float. */
export function decimalToRaw(text: unknown, decimals: number): string | null {
  if (typeof text !== 'string' || !/^\d{1,30}(\.\d{1,30})?$/.test(text)) return null
  const [whole = '0', frac = ''] = text.split('.')
  if (frac.length > decimals && /[1-9]/.test(frac.slice(decimals))) return null // would lose digits
  return BigInt(`${whole}${frac.slice(0, decimals).padEnd(decimals, '0')}`).toString()
}

export interface PositionsServiceOptions {
  deps?: ReaderDeps
  now?: () => number
  ttlMs?: number
}

/**
 * Staking and similar positions that live outside an address's balance, from the network's own source:
 *  - HYPE: Hyperliquid's info API on HyperCore. Staking there is not the HYPE of the HyperEVM, so the balance of an EVM address never shows it.
 *  - Sui: the StakedSui objects the address owns.
 *  - Cardano: the stake account of the address (delegation does not move the funds, so it is not added to the balance).
 * Anything else answers "unsupported". A source that fails is an error, never an empty list.
 */
export function createPositionsService(options: PositionsServiceOptions = {}) {
  const now = options.now ?? Date.now
  const ttl = options.ttlMs ?? 30_000
  const deps = options.deps ?? { timeoutMs: 9000 }
  const hl = new Caller([HL.hostname], deps, { concurrency: 2 })
  const sui = new Caller([SUI.hostname], deps, { concurrency: 1 })
  const koios = new Caller(['api.koios.rest'], deps, { concurrency: 2 })
  const trongrid = new Caller([TRONGRID_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? TRON_GAP_MS, headers: tronHeaders() })
  const tonapi = new Caller([TONAPI_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? GAP_MS })
  const cache = new Map<string, { at: number; value: NSection<PositionsData> }>()
  const inflight = new Map<string, Promise<NSection<PositionsData>>>()

  const info = (body: Record<string, string>) => hl.call(HL, body)

  async function hyperliquid(net: NetworkDef, address: string): Promise<PositionsData> {
    const [summary, delegations, rewards, spot] = await Promise.all([
      info({ type: 'delegatorSummary', user: address }),
      info({ type: 'delegations', user: address }),
      info({ type: 'delegatorRewards', user: address }),
      info({ type: 'spotClearinghouseState', user: address }),
    ])
    if (!isRecord(summary) || !Array.isArray(delegations) || !Array.isArray(rewards) || !isRecord(spot) || !Array.isArray(spot.balances)) throw bad()
    const out: Position[] = []
    const base = { networkKey: net.key, layer: 'hypercore' as const, symbol: 'HYPE', assetId: 'hypercore:HYPE', decimals: 8, counted: true }
    let delegatedSum = 0n
    for (const d of delegations) {
      if (!isRecord(d)) continue
      const raw = decimalToRaw(d.amount, 8)
      const validator = str(d.validator)
      if (raw === null || raw === '0' || !validator || !/^0x[0-9a-fA-F]{40}$/.test(validator)) continue
      delegatedSum += BigInt(raw)
      const until = typeof d.lockedUntilTimestamp === 'number' ? d.lockedUntilTimestamp : null
      out.push({ ...base, id: `hl:delegated:${validator.toLowerCase()}`, protocol: 'hyperliquid-staking', kind: 'delegated', raw, details: { validator: validator.toLowerCase(), lockedUntil: until ? new Date(until).toISOString() : null } })
    }
    const summaryDelegated = decimalToRaw(summary.delegated, 8)
    // The summary and the list describe the same money. If the list is missing a part, the difference is shown, not dropped.
    if (summaryDelegated !== null && BigInt(summaryDelegated) > delegatedSum) out.push({ ...base, id: 'hl:delegated:unlisted', protocol: 'hyperliquid-staking', kind: 'delegated', raw: (BigInt(summaryDelegated) - delegatedSum).toString(), details: {} })
    const undelegated = decimalToRaw(summary.undelegated, 8)
    if (undelegated && undelegated !== '0') out.push({ ...base, id: 'hl:undelegated', protocol: 'hyperliquid-staking', kind: 'undelegated', raw: undelegated, details: {} })
    const pending = decimalToRaw(summary.totalPendingWithdrawal, 8)
    if (pending && pending !== '0') out.push({ ...base, id: 'hl:pending', protocol: 'hyperliquid-staking', kind: 'pending-withdrawal', raw: pending, details: { count: integer(summary.nPendingWithdrawals) } })
    // Rewards credited in the last 30 days. They are already inside the staking balance, so they are shown but not added again.
    const since = now() - 30 * DAY
    let rewardSum = 0n
    for (const r of rewards) {
      if (!isRecord(r) || typeof r.time !== 'number' || r.time < since) continue
      const raw = decimalToRaw(r.totalAmount, 8)
      if (raw) rewardSum += BigInt(raw)
    }
    if (rewardSum > 0n) out.push({ ...base, id: 'hl:rewards30', protocol: 'hyperliquid-staking', kind: 'rewards', raw: rewardSum.toString(), counted: false, details: { periodDays: 30 } })
    for (const b of spot.balances) {
      if (!isRecord(b)) continue
      const coin = str(b.coin)
      const raw = decimalToRaw(b.total, 8)
      if (!coin || !/^[A-Za-z0-9@_-]{1,20}$/.test(coin) || raw === null || raw === '0') continue
      out.push({ id: `hl:spot:${coin}`, networkKey: net.key, layer: 'hypercore', protocol: 'hyperliquid-spot', kind: 'spot', assetId: `hypercore:${coin}`, symbol: coin, raw, decimals: 8, counted: true, details: {} })
    }
    return { positions: out, notes: ['withdrawal-dates-not-given'] }
  }

  async function suiStaking(net: NetworkDef, address: string): Promise<PositionsData> {
    if (!/^0x[0-9a-f]{64}$/.test(address)) throw new EngineError('invalid_address')
    const res = await sui.call(SUI, { query: `{ address(address: "${address}") { objects(first: 50, filter: { type: "0x3::staking_pool::StakedSui" }) { pageInfo { hasNextPage } nodes { address contents { json } } } } }` })
    const objects = isRecord(res) && isRecord(res.data) && isRecord(res.data.address) && isRecord(res.data.address.objects) ? res.data.address.objects : null
    if (!objects || !Array.isArray(objects.nodes)) throw bad()
    const out: Position[] = []
    for (const n of objects.nodes) {
      const json = isRecord(n) && isRecord(n.contents) ? n.contents.json : null
      if (!isRecord(json)) continue
      const raw = rawAmount(json.principal)
      const pool = str(json.pool_id)
      const id = isRecord(n) ? str(n.address) : null
      if (raw === null || !pool || !id || !/^0x[0-9a-f]{1,64}$/.test(pool)) continue
      out.push({ id: `sui:stake:${id}`, networkKey: net.key, layer: 'native-chain', protocol: 'sui-staking', kind: 'delegated', assetId: 'native', symbol: 'SUI', raw, decimals: 9, counted: true, details: { pool, activationEpoch: integer(json.stake_activation_epoch) } })
    }
    return { positions: out, notes: objects.pageInfo && isRecord(objects.pageInfo) && objects.pageInfo.hasNextPage === true ? ['rewards-not-read', 'list-truncated'] : ['rewards-not-read'] }
  }

  async function cardano(net: NetworkDef, address: string): Promise<PositionsData> {
    let stake: string | null = null
    if (isCardanoStake(address)) stake = address
    else {
      const info = await koios.call(new URL(`${KOIOS}/address_info`), { _addresses: [address] })
      if (!Array.isArray(info)) throw bad()
      stake = isRecord(info[0]) ? str(info[0].stake_address) : null
    }
    if (!stake || !/^stake1[0-9a-z]{50,60}$/.test(stake)) return { positions: [], notes: [] }
    const acct = await koios.call(new URL(`${KOIOS}/account_info`), { _stake_addresses: [stake] })
    const row = Array.isArray(acct) && isRecord(acct[0]) ? acct[0] : null
    if (!row) throw bad()
    const out: Position[] = []
    const pool = str(row.delegated_pool)
    const total = rawAmount(row.total_balance)
    const common = { networkKey: net.key, layer: 'native-chain' as const, assetId: 'native', symbol: 'ADA', decimals: 6, protocol: 'cardano-delegation' as const }
    if (pool && row.status === 'registered' && total && total !== '0') out.push({ ...common, id: `ada:delegated:${stake}`, kind: 'delegated', raw: total, counted: false, details: { pool, scope: 'stake-account' } })
    const rewards = rawAmount(row.rewards_available)
    if (rewards && rewards !== '0') out.push({ ...common, id: `ada:rewards:${stake}`, kind: 'rewards', raw: rewards, counted: true, details: { scope: 'stake-account' } })
    return { positions: out, notes: ['stake-account-wide'] }
  }

  /** TON nominator pools and liquid staking pools that TonAPI knows for the account. The shape was read from the documentation; no staking account was found to test it on real data. */
  async function tonStaking(net: NetworkDef, address: string): Promise<PositionsData> {
    const a = parseTonAddress(address)
    if (!a) throw new EngineError('invalid_address')
    const out = await tonapi.call(new URL(`https://${TONAPI_HOST}/v2/staking/nominator/${a}/pools`))
    if (!isRecord(out) || !Array.isArray(out.pools)) throw bad()
    const positions: Position[] = []
    const common = { networkKey: net.key, layer: 'native-chain' as const, assetId: 'native', symbol: 'TON', decimals: 9, protocol: 'ton-staking' as const, counted: true }
    for (const p of out.pools) {
      if (!isRecord(p)) continue
      const pool = str(p.pool)
      if (!pool || !parseTonAddress(pool)) continue
      const rows: Array<[string, PositionKind, unknown]> = [['staked', 'delegated', p.amount], ['deposit-pending', 'undelegated', p.pending_deposit], ['withdraw-pending', 'pending-withdrawal', p.pending_withdraw], ['withdraw-ready', 'undelegated', p.ready_withdraw]]
      for (const [tag, kind, value] of rows) {
        const raw = typeof value === 'number' ? (Number.isSafeInteger(value) && value >= 0 ? String(value) : null) : rawAmount(value)
        if (raw && raw !== '0') positions.push({ ...common, id: `ton:${tag}:${pool}`, kind, raw, details: { pool: parseTonAddress(pool) } })
      }
    }
    return { positions, notes: [] }
  }

  /**
   * TRON Stake 2.0 from the account itself: TRX staked for bandwidth or energy, TRX delegated to other accounts, TRX being unstaked
   * (with the time it can be withdrawn), voting rewards not yet withdrawn, and the bandwidth and energy the account has. The TRON_POWER
   * entry is the voting weight of the same stake, so it is not added. Resources delegated TO the account are not the account's funds.
   */
  async function tronStaking(net: NetworkDef, address: string): Promise<PositionsData> {
    const a = parseTronAddress(address)
    if (!a) throw new EngineError('invalid_address')
    const acct = accountRow(await trongrid.call(new URL(`https://${TRONGRID_HOST}/v1/accounts/${a}`)))
    if (!acct) return { positions: [], resources: [], notes: [] }
    const positions: Position[] = []
    const common = { networkKey: net.key, layer: 'native-chain' as const, assetId: 'native', symbol: 'TRX', decimals: 6, protocol: 'tron-staking' as const, counted: true }
    if (Array.isArray(acct.frozenV2)) {
      for (const f of acct.frozenV2) {
        if (!isRecord(f) || f.type === 'TRON_POWER') continue
        const raw = sun(f.amount)
        if (raw && raw !== '0') positions.push({ ...common, id: `trx:staked:${f.type === 'ENERGY' ? 'energy' : 'bandwidth'}`, kind: 'delegated', raw, details: {} })
      }
    }
    const res = isRecord(acct.account_resource) ? acct.account_resource : {}
    const out = [sun(acct.delegated_frozenV2_balance_for_bandwidth), sun(res.delegated_frozenV2_balance_for_energy)].reduce((s, v) => s + BigInt(v ?? '0'), 0n)
    if (out > 0n) positions.push({ ...common, id: 'trx:delegated-out', kind: 'delegated', raw: out.toString(), details: {} })
    if (Array.isArray(acct.unfrozenV2)) {
      for (const u of acct.unfrozenV2) {
        if (!isRecord(u)) continue
        const raw = sun(u.unfreeze_amount)
        const at = integer(u.unfreeze_expire_time)
        if (raw && raw !== '0') positions.push({ ...common, id: `trx:unstaking:${at ?? 'unknown'}`, kind: 'pending-withdrawal', raw, details: { lockedUntil: at ? new Date(at).toISOString() : null } })
      }
    }
    const reward = await trongrid.call(new URL(`https://${TRONGRID_HOST}/wallet/getReward`), { address: a, visible: true })
    const rewardRaw = isRecord(reward) ? sun(reward.reward) : null
    if (rewardRaw && rewardRaw !== '0') positions.push({ ...common, id: 'trx:voting-rewards', kind: 'rewards', raw: rewardRaw, details: {} })
    const r = await trongrid.call(new URL(`https://${TRONGRID_HOST}/wallet/getaccountresource`), { address: a, visible: true })
    const resources: PositionResource[] = []
    if (isRecord(r)) {
      const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
      resources.push({ id: 'bandwidth', used: n(r.freeNetUsed) + n(r.NetUsed), limit: n(r.freeNetLimit) + n(r.NetLimit) }, { id: 'energy', used: n(r.EnergyUsed), limit: n(r.EnergyLimit) })
    }
    return { positions, resources, notes: [] }
  }

  /**
   * NEAR staking: FastNEAR lists the pools an account has touched, and each pool contract says what the account has staked and what is
   * waiting. The staked balance already includes the rewards, which accrue into it, so none is listed on its own.
   */
  async function nearStaking(net: NetworkDef, address: string): Promise<PositionsData> {
    const a = parseNearAccount(address)
    if (!a) throw new EngineError('invalid_address')
    const { rpc, fast } = nearCallers(deps)
    const out = await fast.call(new URL(`https://${FASTNEAR_HOST}/v1/account/${a}/staking`))
    if (!isRecord(out) || !Array.isArray(out.pools)) throw bad()
    const pools = out.pools.flatMap((p: unknown) => (isRecord(p) && typeof p.pool_id === 'string' && parseNearAccount(p.pool_id) ? [p.pool_id] : [])).slice(0, 8)
    const positions: Position[] = []
    const common = { networkKey: net.key, layer: 'native-chain' as const, assetId: 'native', symbol: 'NEAR', decimals: 24, protocol: 'near-staking' as const, counted: true }
    for (const pool of pools) {
      const acct = await nearView(rpc, pool, 'get_account', { account_id: a })
      if (!isRecord(acct)) throw bad()
      const staked = rawAmount(acct.staked_balance)
      const unstaked = rawAmount(acct.unstaked_balance)
      if (staked && staked !== '0') positions.push({ ...common, id: `near:staked:${pool}`, kind: 'delegated', raw: staked, details: { pool } })
      if (unstaked && unstaked !== '0') positions.push({ ...common, id: `near:unstaked:${pool}`, kind: acct.can_withdraw === true ? 'undelegated' : 'pending-withdrawal', raw: unstaked, details: { pool } })
    }
    return { positions, notes: ['rewards-not-read'] }
  }

  async function compute(net: NetworkDef, address: string): Promise<NSection<PositionsData>> {
    try {
      if (net.key === 'hyperevm') return { status: 'ok', data: await hyperliquid(net, address) }
      if (net.key === 'sui') return { status: 'ok', data: await suiStaking(net, address) }
      if (net.key === 'cardano') return { status: 'ok', data: await cardano(net, address) }
      if (net.key === 'ton') return { status: 'ok', data: await tonStaking(net, address) }
      if (net.key === 'tron') return { status: 'ok', data: await tronStaking(net, address) }
      if (net.key === 'near') return { status: 'ok', data: await nearStaking(net, address) }
      return { status: 'unsupported', reason: 'No source of staking or other positions was adopted for this network.' }
    } catch (e) {
      return { status: 'error', error: { code: e instanceof EngineError ? e.code : 'provider_unavailable' } }
    }
  }

  return {
    async read(net: NetworkDef, address: string): Promise<PositionsResponse> {
      const key = `${net.scope}|${address}`
      const hit = cache.get(key)
      let value: NSection<PositionsData>
      if (hit && now() - hit.at < ttl) value = hit.value
      else {
        const running = inflight.get(key)
        const job = running ?? compute(net, address).finally(() => inflight.delete(key))
        if (!running) inflight.set(key, job)
        value = await job
        if (value.status !== 'error') cache.set(key, { at: now(), value })
      }
      return { network: { key: net.key, scope: net.scope }, address, section: 'positions', generatedAt: new Date(now()).toISOString(), result: value }
    },
  }
}
export type PositionsService = ReturnType<typeof createPositionsService>
