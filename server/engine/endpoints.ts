import type { EndpointSpec } from './handler.js'
import { STATUS_BY_CODE } from './errors.js'

/**
 * What each wallet endpoint does, apart from the Vercel wrapper in api/wallet/*. Keeping them here lets the tests run the
 * exact same code with a fake engine.
 */

/** GET /api/wallet/overview: the balance, the tokens and the recent activity, each with its own status. Only when all three fail does it answer with an error status. */
export const overviewSpec: EndpointSpec = {
  async run(query, engine) {
    const overview = await engine.getOverview(query.address, { refresh: query.refresh })
    const failed = [overview.nativeBalance, overview.tokens, overview.activity].flatMap((s) => (s.status === 'error' ? [s.error] : []))
    if (failed.length === 3) return { status: STATUS_BY_CODE[failed[0].code], body: overview, error: failed[0] }
    return { body: overview }
  },
}

/** GET /api/wallet/balance: the native ETH balance, read through the Base Sepolia RPC. */
export const balanceSpec: EndpointSpec = {
  async run(query, engine) {
    const section = await engine.getNativeBalance(query.address, { refresh: query.refresh })
    return section.status === 'error' ? { status: STATUS_BY_CODE[section.error.code], body: {}, error: section.error } : { body: section }
  },
}

/** GET /api/wallet/tokens: the ERC-20 tokens an address holds, from the indexer. `cursor` asks for the next page. */
export const tokensSpec: EndpointSpec = {
  rules: { cursor: 'tokens' },
  async run(query, engine) {
    const section = await engine.getTokens(query.address, { refresh: query.refresh, cursor: query.cursor })
    return section.status === 'error' ? { status: STATUS_BY_CODE[section.error.code], body: {}, error: section.error } : { body: section }
  },
}

/** GET /api/wallet/transactions: recent activity (transactions and ERC-20 transfers merged, newest first). `cursor` asks for the next page. */
export const transactionsSpec: EndpointSpec = {
  rules: { cursor: 'activity' },
  async run(query, engine) {
    const section = await engine.getActivity(query.address, { refresh: query.refresh, cursor: query.cursor })
    return section.status === 'error' ? { status: STATUS_BY_CODE[section.error.code], body: {}, error: section.error } : { body: section }
  },
}
