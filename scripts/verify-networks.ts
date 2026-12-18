/**
 * Reads every network of the registry with the REAL readers and prints what actually worked. Read only: public addresses, no
 * keys, no accounts. It is how a network earns the state in src/shared/networks.ts, and it can be run again at any time:
 *   bun run scripts/verify-networks.ts
 * Each network is asked for its balance, its tokens and the first page of its activity, plus a second page when the first one
 * says there is more, so pagination is proven too. Failures are printed as failures.
 */
import { createNetworkService } from '../server/networks/service'
import { NETWORKS, networkByKey, type CapabilityKey } from '../src/shared/networks'

// Public addresses of well known, busy accounts of each network (taken from public explorers and chain data).
const SAMPLE: Record<string, string> = {
  ethereum: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  'ethereum-sepolia': '0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9',
  base: '0x4200000000000000000000000000000000000016',
  avalanche: '0x9f8c163cBA728e99993ABe7495F06c0A3c8Ac8b9',
  bnb: '0x8894E0a0c962CB723c1976a4421c95949bE2D4E3',
  hyperevm: '0x2222222222222222222222222222222222222222',
  solana: 'GThUX1Atko4tqhN2NaiTazWSeFWMuiUvfFnyJyUghFMJ',
  sui: '0xa7ed68e2130b8a169f1f608200be020104fb52c0ee83ef6787f747d322b9cf70',
  cardano: 'addr1qya5uyw03aqtumt37fwltcywdwgm6eyetsx2xv88e2azxqgnydhmxm3wvy52zd2r9zts467ddv450qknnnmztu0mrenqp0a56h',
}

const only = process.argv[2]
const service = createNetworkService({ ttlMs: 0 })
for (const net of NETWORKS) {
  if (net.key === 'base-sepolia' || (only && net.key !== only)) continue
  const address = SAMPLE[net.key]
  const line: string[] = []
  for (const section of ['balance', 'tokens', 'activity'] as const) {
    const started = Date.now()
    const r = await service.read(net, address, section, null)
    const ms = Date.now() - started
    const res = r.result
    if (res.status === 'ok') {
      const d = res.data as { items?: unknown[]; nextCursor?: string | null; raw?: string }
      let extra = ''
      if (section !== 'balance' && d.nextCursor) {
        const p2 = await service.read(net, address, section, d.nextCursor)
        extra = ` page2=${p2.result.status === 'ok' ? `ok(${(p2.result.data as { items: unknown[] }).items.length})` : p2.result.status}`
      }
      line.push(`${section}=ok ${section === 'balance' ? `raw=${d.raw}` : `items=${d.items?.length}`}${extra} ${ms}ms`)
    } else if (res.status === 'error') line.push(`${section}=ERROR(${res.error.code}) ${ms}ms`)
    else line.push(`${section}=unsupported`)
  }
  const claimed = (Object.entries(net.capabilities) as Array<[CapabilityKey, { state: string }]>).filter(([k]) => k !== 'analysis').map(([k, c]) => `${k}:${c.state}`).join(' ')
  console.log(`${net.key.padEnd(17)} [${networkByKey(net.key)?.state}] claimed(${claimed})\n    verified: ${line.join(' | ')}`)
}
