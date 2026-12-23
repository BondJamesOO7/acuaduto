/**
 * Checks every well-known token of server/networks/curated.ts against the live contract: symbol() and decimals() must match what
 * the list says. Read only, public RPC, no keys. Run it with `bun run scripts/verify-curated-tokens.ts`.
 */
import { CURATED_TOKENS } from '../server/networks/curated'

const RPC: Record<string, string> = { base: 'https://mainnet.base.org', bnb: 'https://bsc-dataseed.binance.org', hyperevm: 'https://rpc.hyperliquid.xyz/evm', arbitrum: 'https://arb1.arbitrum.io/rpc', polygon: 'https://polygon-bor-rpc.publicnode.com' }
const call = async (url: string, to: string, data: string): Promise<string> => {
  const r = (await (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_call', params: [{ to, data }, 'latest'] }) })).json()) as { result?: string; error?: unknown }
  if (typeof r.result !== 'string') throw new Error(`no result for ${to}`)
  return r.result
}
const text = (hex: string): string => {
  const b = Buffer.from(hex.slice(2), 'hex')
  if (b.length >= 64) {
    const len = Number(BigInt(`0x${b.subarray(32, 64).toString('hex')}`))
    return b.subarray(64, 64 + len).toString('utf8')
  }
  return b.toString('utf8').replace(/\0/g, '')
}
let bad = 0
for (const [net, list] of Object.entries(CURATED_TOKENS)) {
  for (const t of list) {
    await new Promise((r) => setTimeout(r, 900))
    try {
      const url = RPC[net] ?? ''
      const symbol = text(await call(url, t.address, '0x95d89b41'))
      const decimals = Number(BigInt(await call(url, t.address, '0x313ce567')))
      const ok = symbol.toLowerCase() === t.symbol.toLowerCase() && decimals === t.decimals
      if (!ok) bad++
      console.log(`${net.padEnd(9)}${t.symbol.padEnd(7)} on chain: ${symbol} / ${decimals} ${ok ? 'OK' : 'MISMATCH'}`)
    } catch (e) {
      bad++
      console.log(`${net.padEnd(9)}${t.symbol.padEnd(7)} ERROR ${(e as Error).message}`)
    }
  }
}
process.exit(bad === 0 ? 0 : 1)
