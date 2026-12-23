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
}
const WRAPPED: Record<string, string[]> = {
  ethereum: ['0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'],
  base: ['0x4200000000000000000000000000000000000006'],
  bnb: ['0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c'],
  hyperevm: ['0x5555555555555555555555555555555555555555'],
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
    return nativeSymbol || networkKey
  }
  return `${networkKey}:${assetId}`
}
