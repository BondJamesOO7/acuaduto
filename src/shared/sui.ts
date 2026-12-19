/**
 * What a Sui transaction says about one address, read by fixed rules from fields the public GraphQL service returns.
 * It is pure: no network, no clock. Every reading names the fields it rests on, and a reading is only produced when those
 * fields are complete. Sui's names (modules, functions, coin symbols) are claims made by whoever published them, so they are
 * shown as reported and never used to say what a protocol is.
 */

export interface SuiRawCommand {
  kind: string
  call: { package: string; module: string; function: string } | null
}

export interface SuiRawTx {
  digest: string
  /** Null for system transactions. */
  sender: string | null
  kind: string
  commands: SuiRawCommand[]
  commandsTruncated: boolean
  status: 'success' | 'failed' | 'unknown'
  /** The execution error message of a failed transaction, as reported. */
  errorMessage: string | null
  gas: { computation: string; storage: string; rebate: string } | null
  balanceChanges: Array<{ owner: string; coinType: string; amount: string }>
  balanceChangesTruncated: boolean
}

export interface SuiCoinInfo {
  decimals: number | null
  symbol: string | null
}

export type SuiReadingCode =
  | 'system'
  | 'gas-only'
  | 'no-balance-change'
  | 'sent-assets'
  | 'received-assets'
  | 'possible-exchange'
  | 'contract-call'
  | 'object-transfer'
  | 'affected'
  | 'failed'

export interface SuiReading {
  code: SuiReadingCode
  /** A fact is read directly; an interpretation follows a rule over facts; a hypothesis is a possibility the records do not confirm. */
  epistemic: 'fact' | 'interpretation' | 'hypothesis'
}

export interface SuiBalanceChange {
  coinType: string
  /** Signed, in the coin's smallest unit. */
  amount: string
  decimals: number | null
  /** The symbol the coin's creator chose. It is a claim, not a verified identity. */
  symbol: string | null
  /** True when this entry is only the gas of a transaction the address sent. */
  isGas: boolean
}

export interface SuiView {
  /** The kind of transaction, as the service names it. */
  txKind: string
  role: 'sender' | 'affected' | 'system'
  gas: { computation: string; storage: string; rebate: string; net: string } | null
  calls: Array<{ package: string; module: string; function: string }>
  commandKinds: string[]
  balanceChanges: SuiBalanceChange[]
  failure: { abortCode: string | null; location: string | null; message: string } | null
  /** True when a list the readings depend on was cut by the service's page size. */
  incomplete: boolean
  readings: SuiReading[]
}

const SUI_COIN = /^0x0*2::sui::SUI$/

export const isSuiCoin = (coinType: string): boolean => SUI_COIN.test(coinType)

const big = (v: string): bigint | null => (/^-?\d{1,40}$/.test(v) ? BigInt(v) : null)

export function interpretSui(tx: SuiRawTx, address: string, coins: Record<string, SuiCoinInfo> = {}): SuiView {
  const me = address.toLowerCase()
  const role: SuiView['role'] = tx.sender === null || tx.kind !== 'ProgrammableTransaction' ? 'system' : tx.sender.toLowerCase() === me ? 'sender' : 'affected'

  const comp = tx.gas ? big(tx.gas.computation) : null
  const stor = tx.gas ? big(tx.gas.storage) : null
  const reb = tx.gas ? big(tx.gas.rebate) : null
  const gasNet = comp !== null && stor !== null && reb !== null ? comp + stor - reb : null
  const gas = tx.gas && gasNet !== null ? { ...tx.gas, net: gasNet.toString() } : null

  const own = tx.balanceChanges.filter((b) => b.owner.toLowerCase() === me)
  const incomplete = tx.balanceChangesTruncated || tx.commandsTruncated
  const calls = tx.commands.flatMap((c) => (c.call ? [c.call] : []))

  // The SUI entry of the sender holds the gas. Only what is left after the gas is a movement of assets.
  const balanceChanges: SuiBalanceChange[] = own.map((b) => {
    const info = coins[b.coinType]
    return { coinType: b.coinType, amount: b.amount, decimals: isSuiCoin(b.coinType) ? 9 : info?.decimals ?? null, symbol: isSuiCoin(b.coinType) ? 'SUI' : info?.symbol ?? null, isGas: false }
  })
  const movements: Array<{ coinType: string; delta: bigint }> = []
  let gasOnly = false
  for (const [i, b] of own.entries()) {
    const delta = big(b.amount)
    if (delta === null) continue
    if (role === 'sender' && isSuiCoin(b.coinType) && gasNet !== null) {
      const rest = delta + gasNet
      if (rest === 0n) {
        gasOnly = true
        balanceChanges[i] = { ...balanceChanges[i], isGas: true }
        continue
      }
      movements.push({ coinType: b.coinType, delta: rest })
      continue
    }
    if (delta !== 0n) movements.push({ coinType: b.coinType, delta })
  }

  const readings: SuiReading[] = []
  if (role === 'system') readings.push({ code: 'system', epistemic: 'fact' })
  else {
    const out = movements.filter((m) => m.delta < 0n)
    const into = movements.filter((m) => m.delta > 0n)
    // Reading movements needs the whole list of balance changes. With a cut list nothing is concluded from it.
    if (!tx.balanceChangesTruncated) {
      if (out.length > 0 && into.length > 0 && new Set([...out, ...into].map((m) => m.coinType)).size > 1) readings.push({ code: 'possible-exchange', epistemic: 'hypothesis' })
      else if (out.length > 0) readings.push({ code: 'sent-assets', epistemic: 'interpretation' })
      else if (into.length > 0) readings.push({ code: 'received-assets', epistemic: 'interpretation' })
      else if (role === 'sender' && gasOnly) readings.push({ code: 'gas-only', epistemic: 'interpretation' })
      else if (role === 'sender' && own.length === 0) readings.push({ code: 'no-balance-change', epistemic: 'fact' })
      else if (role === 'affected') readings.push({ code: 'affected', epistemic: 'fact' })
    }
    if (calls.length > 0) readings.push({ code: 'contract-call', epistemic: 'fact' })
    if (tx.commands.some((c) => c.kind === 'TransferObjects')) readings.push({ code: 'object-transfer', epistemic: 'fact' })
  }
  if (tx.status === 'failed') readings.push({ code: 'failed', epistemic: 'fact' })

  const msg = tx.errorMessage?.slice(0, 240) ?? null
  const failure = tx.status === 'failed' ? { abortCode: msg?.match(/abort code: (\d{1,20})/)?.[1] ?? null, location: msg?.match(/from '([^']{1,200})'/)?.[1] ?? null, message: msg ?? '' } : null

  return {
    txKind: tx.kind,
    role,
    gas,
    calls: calls.slice(0, 12),
    commandKinds: [...new Set(tx.commands.map((c) => c.kind))],
    balanceChanges,
    failure,
    incomplete,
    readings,
  }
}
