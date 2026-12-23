/**
 * Audit of what each network really gives for a public address, with REAL read-only calls: native balance (and a second,
 * independent RPC to compare it), tokens with their decimals, prices, history and positions. Nothing is written anywhere.
 *   bun run scripts/audit-chains.ts            all networks with a sample address
 *   bun run scripts/audit-chains.ts sui        one network
 * The output is the evidence behind docs/CHAIN_INTEGRATION_STATUS.md.
 */
import { createNetworkService } from '../server/networks/service'
import { createPositionsService } from '../server/portfolio/positions'
import { createPriceService } from '../server/portfolio/prices'
import { NETWORKS, networkByKey } from '../src/shared/networks'

const SAMPLE: Record<string, string[]> = {
  ethereum: ['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'],
  base: ['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'],
  avalanche: ['0x9f8c163cBA728e99993ABe7495F06c0A3c8Ac8b9'],
  bnb: ['0x8894E0a0c962CB723c1976a4421c95949bE2D4E3'],
  hyperevm: ['0x000000000056f99d36b6f2e0c51fd41496bbacb8'],
  solana: ['GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ'],
  sui: ['0x399045933662eaf26bc6266cfc33d81dab4e262790ab00207c3b5eea05d5811d'],
  cardano: ['addr1q8crg6xcn6d6ec5fqhe2az6w3wmjeakzhvry3g4ngw3cfhzf79qsdmm5dsknt9ecr5w468r9ey0fxwkdrwh08ly3tu9snevt6z', 'stake1u8mt5gqclkq0swmvzx9lvq4jgwsnx9yh030yrxwqwllu0mq2m0l4n'],
  'ethereum-sepolia': ['0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9'],
  ton: ['UQAmdkI6NheiTIhGZX1c7sLJt9o2dXKxkpCMNsBaprmcIvTy'],
  arbitrum: ['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', '0x489ee077994B6658eAfA855C308275EAd8097C4A'],
  polygon: ['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045', '0x0d0707963952f2fba59dd06f2b425ace40b492fe'],
  arc: ['0xfb2EB53061b56cC8A335AD97A0c8A2A819dD6ADE'],
  'arc-testnet': ['0xfb2EB53061b56cC8A335AD97A0c8A2A819dD6ADE'],
  'robinhood-chain': ['0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045'],
}
const SECOND_RPC: Record<string, string> = {
  ethereum: 'https://eth.drpc.org',
  base: 'https://base.drpc.org',
  avalanche: 'https://avalanche-c-chain-rpc.publicnode.com',
  bnb: 'https://bsc-rpc.publicnode.com',
  hyperevm: 'https://rpc.hyperliquid.xyz/evm',
  arbitrum: 'https://arbitrum.drpc.org',
  polygon: 'https://polygon-rpc.com',
}
const only = process.argv[2]
const svc = createNetworkService({ ttlMs: 0 })
const prices = createPriceService()
const positions = createPositionsService()
const fmt = (raw: string, d: number | null) => (d === null ? `${raw}(raw)` : (Number(BigInt(raw)) / 10 ** d).toLocaleString('en-US', { maximumFractionDigits: 4 }))

for (const net of NETWORKS) {
  if (net.key === 'base-sepolia' || (only && net.key !== only)) continue
  for (const address of SAMPLE[net.key] ?? []) {
    const out: string[] = [`## ${net.key} ${address.slice(0, 12)}…`]
    const bal = await svc.read(net, address, 'balance', null)
    if (bal.result.status === 'ok') {
      const b = bal.result.data as { raw: string; decimals: number; symbol: string }
      out.push(`balance ${fmt(b.raw, b.decimals)} ${b.symbol}`)
      const rpc = SECOND_RPC[net.key]
      if (rpc && net.family === 'evm') {
        try {
          const r = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [address, 'latest'] }) })
          const j = (await r.json()) as { result?: string }
          const other = j.result ? BigInt(j.result).toString() : null
          const diff = other === null ? null : Math.abs(Number(BigInt(b.raw) - BigInt(other)) / 1e18)
          out.push(`second RPC ${other === null ? 'no answer' : (diff ?? 1) < 0.001 ? 'same (±0.001)' : `DIFFERS by ${diff}`}`)
        } catch {
          out.push('second RPC failed')
        }
      }
    } else out.push(`balance ${bal.result.status} ${(bal.result as { error?: { code: string } }).error?.code ?? ''}`)
    const tok = await svc.read(net, address, 'tokens', null)
    let ids: string[] = ['native']
    if (tok.result.status === 'ok') {
      const items = (tok.result.data as { items: Array<{ id: string; symbol: string | null; raw: string; decimals: number | null }> }).items
      ids = ['native', ...items.map((t) => t.id)]
      const unknown = items.filter((t) => t.decimals === null).length
      out.push(`tokens ${items.length} (decimals unknown: ${unknown}) ${items.slice(0, 4).map((t) => `${t.symbol ?? '?'}=${fmt(t.raw, t.decimals)}`).join(' ')}`)
    } else out.push(`tokens ${tok.result.status}${(tok.result as { reason?: string }).reason ? ' ' + (tok.result as { reason?: string }).reason : ''}`)
    const p = await prices.read(net, ids.slice(0, 40))
    out.push(`prices ${Object.keys(p.quotes).length}/${ids.slice(0, 40).length} (native ${p.quotes.native?.usd ?? 'none'})`)
    const act = await svc.read(net, address, 'activity', null)
    out.push(act.result.status === 'ok' ? `history ${(act.result.data as { items: unknown[] }).items.length} items, more=${(act.result.data as { nextCursor: string | null }).nextCursor ? 'yes' : 'no'}` : `history ${act.result.status}`)
    const pos = await positions.read(net, address)
    out.push(pos.result.status === 'ok' ? `positions ${pos.result.data.positions.length}: ${[...new Set(pos.result.data.positions.map((x) => x.kind))].join(',')}` : `positions ${pos.result.status}`)
    console.log(out.join(' | '))
  }
}
void networkByKey
