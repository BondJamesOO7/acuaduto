
import { parseAddress } from './address.js'
import { parseTonAddress } from './ton.js'
import { looksLikeNear, parseNearAccount } from './near.js'
import { parseTronAddress } from './tron.js'

/**
 * The networks Meridian can READ, in one list, by family. A family is a way of identifying accounts and activity: EVM has chain ids,
 * 0x addresses, transaction hashes and logs; Solana has base58 accounts and signatures; Sui has 32-byte addresses and digests;
 * Cardano has bech32 addresses, UTxOs and transaction hashes. They are never forced into one model and an address is never converted
 * from one family to another. Every account and every record is scoped by its network, so the same EVM address on two networks is
 * two separate accounts.
 *
 * "State" is a statement about what really works, from a read that was run (see docs/08-networks.md and scripts/verify-networks.ts):
 *   active      reading works for every capability the network lists as available
 *   limited     some capabilities work and others do not, or the source has limits that matter (see `limits`)
 *   planned     no source was verified yet; nothing is read
 *   unavailable nothing could be read from an acceptable source
 * A network in the selector is not "active" because it is listed.
 */
export type NetworkFamily = 'evm' | 'solana' | 'sui' | 'cardano' | 'ton' | 'tron' | 'near'
export type NetworkState = 'active' | 'limited' | 'planned' | 'unavailable'
export type CapabilityKey = 'balance' | 'tokens' | 'activity' | 'analysis'
export type CapabilityState = 'available' | 'limited' | 'unavailable'

export interface Capability {
  state: CapabilityState
  /** The source id that provides it (see SOURCES), when there is one. */
  source?: string
  /** What is missing or limited, in English. Shown as is (and translated by the screens). */
  note?: string
}

export interface NetworkSource {
  id: string
  label: string
  /** Who runs it and the conditions that were checked. */
  terms: string
}

export const SOURCES: Record<string, NetworkSource> = {
  'rpc-public': { id: 'rpc-public', label: 'Public JSON-RPC endpoint', terms: 'Public endpoints of the network or a public node provider; no key; rate limits are set by the operator and not guaranteed.' },
  blockscout: { id: 'blockscout', label: 'Blockscout public API', terms: 'Public instance of the open-source explorer; keyless access is rate limited (the response reports the limit); no formal terms page was found.' },
  routescan: { id: 'routescan', label: 'Routescan API (keyless)', terms: 'Keyless tier: 2 requests per second and 10,000 per day. The free plans ask for a visible "Powered by Routescan.io APIs" mention, which the screens show.' },
  alchemy: {
    id: 'alchemy',
    label: 'Alchemy Token API',
    terms: 'Server-side ERC-20 token discovery using a separately configured Alchemy API key. Availability and request limits depend on the account plan.',
  },
  'solana-rpc': { id: 'solana-rpc', label: 'Solana public RPC', terms: 'api.mainnet-beta.solana.com: free, rate limited per IP and per method (the response reports them); meant for light use, no availability promise.' },
  'sui-graphql': { id: 'sui-graphql', label: 'Sui GraphQL (public)', terms: 'graphql.mainnet.sui.io: public, rate limited, no availability promise. The older public JSON-RPC was verified to be deprecated and is not used.' },
  defillama: { id: 'defillama', label: 'DefiLlama public API', terms: 'api.llama.fi: public, no key. Its figures are measurements and labels published by DefiLlama from adapters kept by its community; Meridian does not verify them. Its terms and rate limits were not checked beyond the fact that it answers without a key.' },
  tonapi: { id: 'tonapi', label: 'TonAPI (public)', terms: 'tonapi.io: keyless access answers (checked 2026-12-23) with a low request rate, so calls are spaced about one per second; a key lifts the limit. Verified jetton flags and prices are the service\'s own.' },
  trongrid: { id: 'trongrid', label: 'TronGrid (public)', terms: 'api.trongrid.io: keyless access answers (checked 2026-12-23) at a low rate, so calls are spaced; an API key from the TRON developer portal lifts the limit. Amounts are the network\'s own.' },
  'near-rpc': { id: 'near-rpc', label: 'NEAR public RPC', terms: 'rpc.mainnet.fastnear.com first and rpc.mainnet.near.org as the fallback: public, rate limited (the second throttles bursts with HTTP 429), no availability promise. Used for balances and for what token contracts publish about themselves.' },
  fastnear: { id: 'fastnear', label: 'FastNEAR account index (public)', terms: 'api.fastnear.com: keyless access answers (checked 2026-12-23); it lists the tokens and staking pools an account touches. Its limits and terms were not published in the response.' },
  nearblocks: { id: 'nearblocks', label: 'NearBlocks API (public)', terms: 'api.nearblocks.io: keyless access answers (checked 2026-12-23) with a low rate, so calls are spaced about one per second; a key lifts the limit.' },
  koios: { id: 'koios', label: 'Koios public API', terms: 'api.koios.rest public tier: no key, 5,000 requests per day, 100 per 10 seconds; its terms permit commercial and automated use within those limits.' },
}

export interface NetworkDef {
  /** Stable key for URLs, storage and API calls. Never a chain id. */
  key: string
  name: string
  family: NetworkFamily
  environment: 'mainnet' | 'testnet'
  /** The network's own identifier, as the network reports it (a chain id for EVM). */
  nativeId: string
  /** A namespace:reference identifier, for scoping data by network. */
  scope: string
  /** EVM only. */
  chainId?: number
  symbol: string
  decimals: number
  /** The explorer, for links to an address or a transaction. */
  explorer: { name: string; base: string; addressPath: string; txPath: string }
  /** The accent colour of the network's own identity. Used as a small, discreet mark, never as a background. */
  color: string
  state: NetworkState
  capabilities: Record<CapabilityKey, Capability>
  /** Free text shown when the state is not "active": what blocks it, in English. */
  blocker?: string
  /** Source ids this network reads from. */
  sources: string[]
  /** When these capabilities were verified by a real read (ISO date), or null. */
  verifiedAt: string | null
}

const unavailable = (note: string): Capability => ({ state: 'unavailable', note })
const NO_ANALYSIS = unavailable('The analysis (sessions, patterns, alerts) is built for Base Sepolia only so far.')

export const NETWORKS: readonly NetworkDef[] = [
  {
    key: 'base-sepolia', name: 'Base Sepolia', family: 'evm', environment: 'testnet', nativeId: '84532', scope: 'eip155:84532', chainId: 84532, symbol: 'ETH', decimals: 18,
    explorer: { name: 'BaseScan', base: 'https://sepolia.basescan.org', addressPath: '/address/', txPath: '/tx/' },
    color: '#0052FF', state: 'active', sources: ['rpc-public', 'blockscout'], verifiedAt: '2026-12-18',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'available', source: 'blockscout' }, activity: { state: 'available', source: 'blockscout' }, analysis: { state: 'available', source: 'blockscout' } },
  },
  {
    key: 'ethereum-sepolia', name: 'Ethereum Sepolia', family: 'evm', environment: 'testnet', nativeId: '11155111', scope: 'eip155:11155111', chainId: 11155111, symbol: 'ETH', decimals: 18,
    explorer: { name: 'Etherscan', base: 'https://sepolia.etherscan.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#627EEA', state: 'limited', sources: ['rpc-public', 'blockscout'], verifiedAt: '2026-12-23',
    blocker: 'The balance is read from a public RPC. The Blockscout instance for Sepolia now answers server requests with a bot challenge, so tokens and history are often blocked.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, activity: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'ethereum', name: 'Ethereum', family: 'evm', environment: 'mainnet', nativeId: '1', scope: 'eip155:1', chainId: 1, symbol: 'ETH', decimals: 18,
    explorer: { name: 'Etherscan', base: 'https://etherscan.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#627EEA', state: 'limited', sources: ['rpc-public', 'alchemy', 'routescan'], verifiedAt: '2026-12-23',
    blocker: 'ERC-20 token discovery uses Alchemy when the server-side API key is configured, with Routescan as a fallback. Transaction history continues to use Routescan (2 requests per second, 10,000 per day). The analysis is not built for this network yet.',
    capabilities: {
      balance: { state: 'available', source: 'rpc-public' },
      tokens: { state: 'limited', source: 'alchemy', note: 'Alchemy is preferred when configured; Routescan is used as a fallback. Provider and plan limits apply.' },
      activity: { state: 'limited', source: 'routescan', note: '2 requests per second, 10,000 per day.' },
      analysis: NO_ANALYSIS,
    },
  },
  {
    key: 'base', name: 'Base', family: 'evm', environment: 'mainnet', nativeId: '8453', scope: 'eip155:8453', chainId: 8453, symbol: 'ETH', decimals: 18,
    explorer: { name: 'BaseScan', base: 'https://basescan.org', addressPath: '/address/', txPath: '/tx/' },
    color: '#0052FF', state: 'limited', sources: ['rpc-public'], verifiedAt: '2026-12-18',
    blocker: 'Balance and a short list of well-known tokens can be read. The public indexer for Base answers server requests with a bot challenge, and no other keyless source with history was found.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'rpc-public', note: 'Only a short list of well-known tokens is checked. Other tokens are not seen.' }, activity: unavailable('No keyless indexer reachable from a server.'), analysis: NO_ANALYSIS },
  },
  {
    key: 'avalanche', name: 'Avalanche C-Chain', family: 'evm', environment: 'mainnet', nativeId: '43114', scope: 'eip155:43114', chainId: 43114, symbol: 'AVAX', decimals: 18,
    explorer: { name: 'Snowtrace', base: 'https://snowtrace.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#E84142', state: 'limited', sources: ['rpc-public', 'routescan'], verifiedAt: '2026-12-18',
    blocker: 'The keyless history source allows 2 requests per second and 10,000 per day, and asks for a visible attribution.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'routescan', note: '2 requests per second, 10,000 per day.' }, activity: { state: 'limited', source: 'routescan', note: '2 requests per second, 10,000 per day.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'bnb', name: 'BNB Smart Chain', family: 'evm', environment: 'mainnet', nativeId: '56', scope: 'eip155:56', chainId: 56, symbol: 'BNB', decimals: 18,
    explorer: { name: 'BscScan', base: 'https://bscscan.com', addressPath: '/address/', txPath: '/tx/' },
    color: '#F0B90B', state: 'limited', sources: ['rpc-public'], verifiedAt: '2026-12-18',
    blocker: 'Balance and a short list of well-known tokens can be read. No keyless source with history was found, and the explorers need a key.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'rpc-public', note: 'Only a short list of well-known tokens is checked. Other tokens are not seen.' }, activity: unavailable('No keyless indexer found.'), analysis: NO_ANALYSIS },
  },
  {
    key: 'hyperevm', name: 'HyperEVM', family: 'evm', environment: 'mainnet', nativeId: '999', scope: 'eip155:999', chainId: 999, symbol: 'HYPE', decimals: 18,
    explorer: { name: 'HyperEVMScan', base: 'https://hyperevmscan.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#50D2C1', state: 'limited', sources: ['rpc-public'], verifiedAt: '2026-12-18',
    blocker: 'Balance and a short list of well-known tokens can be read, on HyperEVM (not HyperCore). No keyless source with history was found.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'rpc-public', note: 'Only a short list of well-known tokens is checked. Other tokens are not seen.' }, activity: unavailable('No keyless indexer found.'), analysis: NO_ANALYSIS },
  },
  {
    key: 'solana', name: 'Solana', family: 'solana', environment: 'mainnet', nativeId: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', scope: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp', symbol: 'SOL', decimals: 9,
    explorer: { name: 'Solana Explorer', base: 'https://explorer.solana.com', addressPath: '/address/', txPath: '/tx/' },
    color: '#9945FF', state: 'limited', sources: ['solana-rpc'], verifiedAt: '2026-12-18',
    blocker: 'The public RPC is rate limited per method and offers no availability promise. Transactions are listed by signature without decoding.',
    capabilities: { balance: { state: 'available', source: 'solana-rpc' }, tokens: { state: 'limited', source: 'solana-rpc', note: 'Token accounts show the mint address and amount; names are not read.' }, activity: { state: 'limited', source: 'solana-rpc', note: 'Signatures, time and result only.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'sui', name: 'Sui', family: 'sui', environment: 'mainnet', nativeId: '4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S', scope: 'sui:4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S', symbol: 'SUI', decimals: 9,
    explorer: { name: 'Suiscan', base: 'https://suiscan.xyz/mainnet', addressPath: '/account/', txPath: '/tx/' },
    color: '#4DA2FF', state: 'limited', sources: ['sui-graphql'], verifiedAt: '2026-12-18',
    blocker: 'The public GraphQL service has rate limits and no availability promise. Transactions are listed by digest without decoding.',
    capabilities: { balance: { state: 'available', source: 'sui-graphql' }, tokens: { state: 'limited', source: 'sui-graphql', note: 'Coins show their type, amount and the decimals, symbol and name that their creators published.' }, activity: { state: 'limited', source: 'sui-graphql', note: 'Digest, time, result, the calls made, the balance changes of this address and the gas, read by rules.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'cardano', name: 'Cardano', family: 'cardano', environment: 'mainnet', nativeId: '764824073', scope: 'cardano:764824073', symbol: 'ADA', decimals: 6,
    explorer: { name: 'Cexplorer', base: 'https://cexplorer.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#0033AD', state: 'limited', sources: ['koios'], verifiedAt: '2026-12-18',
    blocker: 'The public tier allows 5,000 requests per day. Shelley payment addresses (addr1...) and stake addresses (stake1...) are read; a stake address stands for every address of its stake key. Transactions are listed by hash without decoding.',
    capabilities: { balance: { state: 'available', source: 'koios' }, tokens: { state: 'limited', source: 'koios', note: 'Native assets show policy, name and quantity.' }, activity: { state: 'limited', source: 'koios', note: 'Hash, block and time only.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'arbitrum', name: 'Arbitrum One', family: 'evm', environment: 'mainnet', nativeId: '42161', scope: 'eip155:42161', chainId: 42161, symbol: 'ETH', decimals: 18,
    explorer: { name: 'Arbiscan', base: 'https://arbiscan.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#28A0F0', state: 'limited', sources: ['rpc-public', 'blockscout'], verifiedAt: '2026-12-23',
    blocker: 'Balance and a short list of well-known tokens are read from the public RPC. History comes from a public indexer that often answers server requests with a bot challenge, and no keyless token list was found.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'rpc-public', note: 'Only a short list of well-known tokens is checked. Other tokens are not seen.' }, activity: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'polygon', name: 'Polygon PoS', family: 'evm', environment: 'mainnet', nativeId: '137', scope: 'eip155:137', chainId: 137, symbol: 'POL', decimals: 18,
    explorer: { name: 'PolygonScan', base: 'https://polygonscan.com', addressPath: '/address/', txPath: '/tx/' },
    color: '#8247E5', state: 'limited', sources: ['rpc-public', 'blockscout'], verifiedAt: '2026-12-23',
    blocker: 'Balance and a short list of well-known tokens are read from the public RPC. History comes from a public indexer that often answers server requests with a bot challenge, and no keyless token list was found. Staking on Polygon is done on Ethereum and is not read.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'rpc-public', note: 'Only a short list of well-known tokens is checked. Other tokens are not seen.' }, activity: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'arc', name: 'Arc', family: 'evm', environment: 'mainnet', nativeId: '5042', scope: 'eip155:5042', chainId: 5042, symbol: 'USDC', decimals: 18,
    explorer: { name: 'Arc Explorer', base: 'https://explorer.arc.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#7C5CFF', state: 'limited', sources: ['rpc-public', 'blockscout'], verifiedAt: '2026-12-23',
    blocker: 'USDC is the native asset: its balance is read once, with 18 decimals, and the ERC-20 view of the same funds (6 decimals) is never added again. Tokens and history come from the public explorer, which may answer server requests with a bot challenge.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, activity: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'robinhood-chain', name: 'Robinhood Chain', family: 'evm', environment: 'mainnet', nativeId: '4663', scope: 'eip155:4663', chainId: 4663, symbol: 'ETH', decimals: 18,
    explorer: { name: 'Robinhood Chain Explorer', base: 'https://robinhoodchain.blockscout.com', addressPath: '/address/', txPath: '/tx/' },
    color: '#6B8E00', state: 'limited', sources: ['rpc-public', 'blockscout'], verifiedAt: '2026-12-23',
    blocker: 'The public RPC is rate limited by Robinhood and not meant for production. Tokens and history come from the public explorer, which may answer server requests with a bot challenge. Tokenized stocks are only listed when the explorer returns them as tokens.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, activity: { state: 'limited', source: 'blockscout', note: 'Often blocked by a bot challenge on the public indexer.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'arc-testnet', name: 'Arc Testnet', family: 'evm', environment: 'testnet', nativeId: '5042002', scope: 'eip155:5042002', chainId: 5042002, symbol: 'USDC', decimals: 18,
    explorer: { name: 'Arc Testnet Explorer', base: 'https://explorer.testnet.arc.io', addressPath: '/address/', txPath: '/tx/' },
    color: '#7C5CFF', state: 'active', sources: ['rpc-public', 'blockscout'], verifiedAt: '2026-12-23',
    blocker: 'Test funds have no market value and are never counted in a portfolio. USDC is the native asset: read once with 18 decimals, never added again as the 6-decimal ERC-20.',
    capabilities: { balance: { state: 'available', source: 'rpc-public' }, tokens: { state: 'available', source: 'blockscout' }, activity: { state: 'available', source: 'blockscout' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'near', name: 'NEAR Protocol', family: 'near', environment: 'mainnet', nativeId: 'mainnet', scope: 'near:mainnet', symbol: 'NEAR', decimals: 24,
    explorer: { name: 'NearBlocks', base: 'https://nearblocks.io', addressPath: '/address/', txPath: '/txns/' },
    color: '#00A86B', state: 'limited', sources: ['near-rpc', 'fastnear', 'nearblocks'], verifiedAt: '2026-12-23',
    blocker: 'Three public services answer without a key. The balance is the whole account balance in NEAR, including the part reserved for storage. Staking pools are found through FastNEAR and read from each pool contract; rewards are inside the staked balance and are not listed on their own.',
    capabilities: { balance: { state: 'available', source: 'near-rpc' }, tokens: { state: 'limited', source: 'fastnear', note: 'Fungible tokens fifteen per page, with the decimals and symbols their contracts publish.' }, activity: { state: 'limited', source: 'nearblocks', note: 'Transactions signed by or sent to the account. Spaced calls, about one per second.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'tron', name: 'TRON', family: 'tron', environment: 'mainnet', nativeId: '0x2b6653dc', scope: 'tron:0x2b6653dc', symbol: 'TRX', decimals: 6,
    explorer: { name: 'Tronscan', base: 'https://tronscan.org', addressPath: '/#/address/', txPath: '/#/transaction/' },
    color: '#C4342B', state: 'limited', sources: ['trongrid'], verifiedAt: '2026-12-23',
    blocker: 'TronGrid answers without a key at a low rate, so a reading takes a few seconds. Token lists are long and full of spam: they are read twenty at a time, with their own decimals and names. TRC-20 transfers received are not listed in the history.',
    capabilities: { balance: { state: 'available', source: 'trongrid' }, tokens: { state: 'limited', source: 'trongrid', note: 'TRC-20 and TRC-10 assets, twenty per page, with the decimals and names the network publishes.' }, activity: { state: 'limited', source: 'trongrid', note: 'Transactions started by or sent to the account. TRC-20 transfers received are not listed.' }, analysis: NO_ANALYSIS },
  },
  {
    key: 'ton', name: 'TON', family: 'ton', environment: 'mainnet', nativeId: '-239', scope: 'ton:-239', symbol: 'TON', decimals: 9,
    explorer: { name: 'Tonviewer', base: 'https://tonviewer.com', addressPath: '/', txPath: '/transaction/' },
    color: '#0098EA', state: 'limited', sources: ['tonapi'], verifiedAt: '2026-12-23',
    blocker: 'The public TonAPI answers without a key at a low rate, so each reading takes a few seconds. Jettons the service flags as scam are left out, and jettons are priced with the service\'s own rates.',
    capabilities: { balance: { state: 'available', source: 'tonapi' }, tokens: { state: 'limited', source: 'tonapi', note: 'Jettons with their own decimals, symbol and name. Scam-flagged jettons are left out.' }, activity: { state: 'limited', source: 'tonapi', note: 'Events of the account, newest first, as the service describes them.' }, analysis: NO_ANALYSIS },
  },
]

export const PRIMARY_NETWORK = 'base-sepolia'
export const networkByKey = (key: string | null | undefined): NetworkDef | undefined => NETWORKS.find((n) => n.key === key)
/** Networks whose state says something can be read. */
export const readableNetworks = (): NetworkDef[] => NETWORKS.filter((n) => n.state === 'active' || n.state === 'limited')
export const hasCapability = (n: NetworkDef, key: CapabilityKey): boolean => n.capabilities[key].state !== 'unavailable'

/** The link to an address or a transaction on the network's explorer. Only built from a validated value. */
export function explorerLink(n: NetworkDef, kind: 'address' | 'tx', id: string): string | null {
  if (!/^[A-Za-z0-9_-]{8,120}$/.test(id)) return null
  // A Cardano stake address has its own page on the explorer.
  if (n.family === 'cardano' && kind === 'address' && id.startsWith('stake1')) return `${n.explorer.base}/stake/${id}`
  return `${n.explorer.base}${kind === 'address' ? n.explorer.addressPath : n.explorer.txPath}${id}`
}

/* ----- addresses, by family ----- */


const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
function base58Decode(text: string): Uint8Array | null {
  const bytes: number[] = [] // little endian while building
  for (const ch of text) {
    let carry = B58.indexOf(ch)
    if (carry < 0) return null
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58
      bytes[i] = carry & 0xff
      carry >>= 8
    }
    while (carry > 0) {
      bytes.push(carry & 0xff)
      carry >>= 8
    }
  }
  for (const ch of text) {
    if (ch !== '1') break
    bytes.push(0) // each leading "1" is a leading zero byte
  }
  return Uint8Array.from(bytes.reverse())
}

/** A Solana account: base58 that decodes to exactly 32 bytes. */
export function parseSolanaAddress(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const v = input.trim()
  if (v.length < 32 || v.length > 44) return null
  const bytes = base58Decode(v)
  return bytes && bytes.length === 32 ? v : null
}

/** A Sui address: "0x" and exactly 64 hex characters. Shorter forms are refused, not padded. */
export function parseSuiAddress(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const v = input.trim()
  return /^0x[0-9a-fA-F]{64}$/.test(v) ? v.toLowerCase() : null
}

const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'
function bech32Polymod(values: number[]): number {
  const gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
  let chk = 1
  for (const v of values) {
    const top = chk >>> 25
    chk = ((chk & 0x1ffffff) << 5) ^ v
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= gen[i]
  }
  return chk >>> 0
}
function bech32Valid(v: string, hrp: string): boolean {
  const sep = v.lastIndexOf('1')
  if (v.slice(0, sep) !== hrp) return false
  const data = v.slice(sep + 1)
  if (data.length < 7) return false
  const values: number[] = []
  for (const ch of data) {
    const i = BECH32.indexOf(ch)
    if (i < 0) return false
    values.push(i)
  }
  const expand = [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)]
  return bech32Polymod([...expand, ...values]) === 1
}
/** A Cardano stake address on mainnet ("stake1...", a reward account). It stands for every payment address that shares its stake key. */
export const isCardanoStake = (v: string): boolean => v.length >= 50 && v.length <= 70 && v === v.toLowerCase() && v.startsWith('stake1') && bech32Valid(v, 'stake')
/** A Cardano mainnet address: a Shelley payment address ("addr1...") or a stake address ("stake1..."), bech32 with a valid checksum. Byron and testnet are refused. */
export function parseCardanoAddress(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const v = input.trim()
  if (v.startsWith('stake1')) return isCardanoStake(v) ? v : null
  if (v.length < 50 || v.length > 120 || v !== v.toLowerCase() || !v.startsWith('addr1')) return null
  return bech32Valid(v, 'addr') ? v : null
}

/** Validates an address for a network's own family. Never converts between families. Returns the normalised address or null. */
export function parseNetworkAddress(n: NetworkDef, input: unknown): string | null {
  switch (n.family) {
    case 'evm':
      return parseAddress(input)
    case 'solana':
      return parseSolanaAddress(input)
    case 'sui':
      return parseSuiAddress(input)
    case 'cardano':
      return parseCardanoAddress(input)
    case 'ton':
      return parseTonAddress(input)
    case 'tron':
      return parseTronAddress(input)
    case 'near':
      return parseNearAccount(input)
  }
}

/** Which family an address is written in, from its shape only. Used to suggest a network; it never selects or converts one. */
export function familyOfAddress(input: string): NetworkFamily | null {
  const v = input.trim()
  if (/^0x[0-9a-fA-F]{40}$/.test(v)) return 'evm'
  if (/^0x[0-9a-fA-F]{64}$/.test(v)) return 'sui'
  if (v.startsWith('addr1') || v.startsWith('stake1')) return 'cardano'
  if (parseTonAddress(v)) return 'ton'
  if (parseTronAddress(v)) return 'tron'
  if (looksLikeNear(v)) return 'near'
  if (parseSolanaAddress(v)) return 'solana'
  return null
}
