/**
 * What an asset is, from its CONTRACT and never from its name: a token can call itself anything. Only contracts Meridian knows are
 * classed. A stablecoin class says what the token aims to track, not that it is safe: it can lose its peg or its issuer can fail.
 * Governance tokens cannot be told apart from any other token without a curated list, so they are not classed at all.
 */
export type AssetClass = 'native' | 'wrapped-native' | 'stablecoin' | 'other'

const STABLE: Record<string, string[]> = {
  ethereum: ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', '0xdac17f958d2ee523a2206206994597c13d831ec7', '0x6b175474e89094c44da98b954eedeac495271d0f'],
  base: ['0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', '0x50c5725949a6f0c72e6c4a641f24049a917db0cb'],
  avalanche: ['0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e'],
  bnb: ['0x55d398326f99059ff775485246999027b3197955', '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'],
  hyperevm: ['0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb'],
  solana: ['epjfwdd5aufqssqem2qn1xzybapc8g4weggkzwytdt1v', 'es9vmfrzacermjfrf4h2fyd4kconky11mcce8benwnyb'],
  sui: ['0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::usdc'],
  ton: ['0:b113a994b5024a16719f69139328eb759596c38a25f59028b146fecdc3621dfe'],
  tron: ['tr7nhqjekqxgtci8q8zy4pl8otszgjlj6t'],
  near: ['17208628f84f5d6ad33f0da3bbbeb27ffcb398eac501a31bd6ad2011e36133a1', 'usdt.tether-token.near'],
  arbitrum: ['0xaf88d065e77c8cc2239327c5edb3a432268e5831', '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9', '0xff970a61a04b1ca14834a43f5de4533ebddb5cc8', '0xda10009cbd5d07dd0cecc66161fc93d7c9000da1'],
  polygon: ['0x3c499c542cef5e3811e1192ce70d8cc03d5c3359', '0xc2132d05d31c914a87c6611c10748aeb04b58e8f', '0x2791bca1f2de4661ed88a30c99a7a9449aa84174', '0x8f3cf7ad23cd3cadbd9735aff958023239c6a063'],
}
const WRAPPED: Record<string, string[]> = {
  ethereum: ['0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'],
  base: ['0x4200000000000000000000000000000000000006'],
  bnb: ['0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c'],
  hyperevm: ['0x5555555555555555555555555555555555555555'],
  arbitrum: ['0x82af49447d8a07e3bd95bd0d56f35241523fbab1'],
}

/** Both lists above are lower case; Solana mints are base58 and case matters in theory, so those are compared lower case only against these known values. */
export function classOf(networkKey: string, assetId: string): AssetClass {
  if (assetId === 'native') return 'native'
  const id = assetId.toLowerCase()
  if (assetId === 'hypercore:HYPE') return 'native'
  if (assetId === 'hypercore:USDC') return 'stablecoin'
  if (STABLE[networkKey]?.includes(id)) return 'stablecoin'
  if (WRAPPED[networkKey]?.includes(id)) return 'wrapped-native'
  return 'other'
}

/**
 * The asset a holding is economically exposed to, when that is certain: native assets, their wrapped form, and the known
 * stablecoins by what they track. Anything else is its own family, named by network and contract.
 */
export function familyOf(networkKey: string, assetId: string, symbol: string | null): string {
  const c = classOf(networkKey, assetId)
  if (c === 'stablecoin') return 'USD stablecoins'
  if (c === 'native' || c === 'wrapped-native') {
    const nativeSymbol = symbol ?? ''
    if (networkKey === 'ethereum' || networkKey === 'base') return 'ETH'
    if (networkKey === 'hyperevm') return 'HYPE'
    if (networkKey === 'bnb') return 'BNB'
    if (networkKey === 'avalanche') return 'AVAX'
    if (networkKey === 'solana') return 'SOL'
    if (networkKey === 'sui') return 'SUI'
    if (networkKey === 'cardano') return 'ADA'
    if (networkKey === 'ton') return 'TON'
    if (networkKey === 'tron') return 'TRX'
    if (networkKey === 'near') return 'NEAR'
    if (networkKey === 'polygon') return 'POL'
    if (networkKey === 'arc' || networkKey === 'arc-testnet') return 'USD stablecoins'
    if (networkKey === 'arbitrum' || networkKey === 'robinhood-chain') return 'ETH'
    return nativeSymbol || networkKey
  }
  return `${networkKey}:${assetId}`
}
