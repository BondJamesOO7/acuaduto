/**
 * Developer tool: builds the Intelligence Core context for one wallet from the REAL sources (Base Sepolia RPC and the
 * Blockscout public API) and prints a summary. It only reads. Usage: bun run scripts/intelligence-probe.ts 0xYourAddress
 */
import { validateWalletContext } from '../src/shared/intelligence/validate'
import { createRuntime } from '../server/engine/handler'
import { createDataLayerFor, getWalletContext } from '../server/intelligence/index'

const address = process.argv[2]
if (!address) {
  console.error('Usage: bun run scripts/intelligence-probe.ts <address>')
  process.exit(1)
}
const layer = createDataLayerFor(createRuntime())
const context = await getWalletContext(layer, { chain: 'base-sepolia', address })
const roundTrip = validateWalletContext(JSON.parse(JSON.stringify(context)))
const e = context.entities
console.log('context', context.id, 'overall', context.provenance.overall)
console.log('validation after JSON round trip:', roundTrip.ok ? 'ok' : roundTrip.errors.slice(0, 5))
console.log('entities', { transactions: Object.keys(e.transactions).length, events: Object.keys(e.events).length, tokens: Object.keys(e.tokens).length, contracts: Object.keys(e.contracts).length, balances: e.balances.length })
console.log('relations', context.relations.length, 'timeline', context.timeline.length, 'conflicts', context.conflicts.length, 'rejected', context.rejected.length)
console.log('gaps', context.gaps.map((g) => `${g.code}(${g.scope}${g.subjects.length ? ',' + g.subjects.length : ''})`))
console.log('datasets', Object.fromEntries(Object.entries(context.provenance).map(([k, v]) => [k, typeof v === 'string' || v === null ? v : `${v.state}/${v.cached ? 'cached' : 'fresh'}/${v.retrievedAt ?? 'n/a'}`])))
const multi = Object.entries(context.transactionEvents).filter(([, ids]) => ids.length > 1)
console.log('transactions with several events:', multi.length)
