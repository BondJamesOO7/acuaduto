/**
 * Well-known token contracts, for the networks that have no keyless token list (Base, BNB Smart Chain, HyperEVM). Only these are
 * asked for, by balanceOf on the chain's own JSON-RPC. Any other token an address holds is NOT seen, and the screen says so.
 * Every entry is checked against the live contract (symbol and decimals) by scripts/verify-curated-tokens.ts.
 */
export interface CuratedToken {
  address: string
  symbol: string
  name: string
  decimals: number
}

export const CURATED_TOKENS: Record<string, CuratedToken[]> = {
  base: [
    { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
    { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 },
    { address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', decimals: 8 },
    { address: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', symbol: 'DAI', name: 'Dai Stablecoin', decimals: 18 },
  ],
  bnb: [
    { address: '0x55d398326f99059fF775485246999027B3197955', symbol: 'USDT', name: 'Tether USD', decimals: 18 },
    { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', symbol: 'USDC', name: 'USD Coin', decimals: 18 },
    { address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', symbol: 'WBNB', name: 'Wrapped BNB', decimals: 18 },
    { address: '0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', symbol: 'BTCB', name: 'Binance-Peg BTCB', decimals: 18 },
    { address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8', symbol: 'ETH', name: 'Binance-Peg Ethereum', decimals: 18 },
  ],
  hyperevm: [
    { address: '0x5555555555555555555555555555555555555555', symbol: 'WHYPE', name: 'Wrapped HYPE', decimals: 18 },
    { address: '0xB8CE59FC3717ada4C02eaDF9682A9e934F625ebb', symbol: 'USD₮0', name: 'USDT0', decimals: 6 },
  ],
}

/** The calldata of balanceOf(address). The address is already validated as 20 hex bytes. */
export function balanceOfCall(address: string): string {
  return `0x70a08231${address.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`
}
