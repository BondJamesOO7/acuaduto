/**
 * Well-known token contracts, for the networks that have no keyless token list (Base, BNB Smart Chain, HyperEVM). Only these are
 * asked for, by balanceOf on the chain's own JSON-RPC. Any other token an address holds is NOT seen, and the screen says so.
 * Every entry is checked against the live contract (symbol and decimals) by scripts/verify-curated-tokens.ts.
 */
export { CURATED_TOKENS, type CuratedToken } from '../../src/shared/curatedTokens.js'

/** The calldata of balanceOf(address). The address is already validated as 20 hex bytes. */
export function balanceOfCall(address: string): string {
  return `0x70a08231${address.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`
}
