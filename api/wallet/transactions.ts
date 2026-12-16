import { transactionsSpec } from '../../server/engine/endpoints.js'
import { createWalletHandler } from '../../server/engine/handler.js'

export default createWalletHandler(transactionsSpec)
