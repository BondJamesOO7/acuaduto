import { balanceSpec } from '../../server/engine/endpoints.js'
import { createWalletHandler } from '../../server/engine/handler.js'

export default createWalletHandler(balanceSpec)
