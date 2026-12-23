# Chain integration status

What each of the 18 networks really gives for a public address, from reads that were run, not from what is programmed.
Last audit: 2026-12-23. Every line says its source, whether it needs a key, whether a real read validated it, and what is missing.
Read only: nothing here signs, moves, swaps, approves or stakes.

How to repeat the evidence:

```
bun run scripts/audit-chains.ts            # every network with a sample address: balance, second RPC, tokens, prices, history, positions
bun run scripts/audit-chains.ts sui        # one network
bun run scripts/verify-curated-tokens.ts   # the known-token lists against the contracts themselves
```

Legend. **ok**: validated with a real read. **partial**: works with a stated limit. **none**: no free source found, or not read.
**not built**: a source exists but no code reads it yet. **n/a**: the network has no such thing.
"Prices" are USD estimates from the source named. An asset the source does not price is shown as not priced, never as zero.

## Matrix (state on 2026-12-23, after the integration run)

| Network | Balance | Tokens | Prices | History | NFTs | Staking | Rewards | DeFi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ethereum | ok | partial | ok | partial | not built | n/a (see note) | n/a | none |
| Arbitrum | ok | partial (known tokens) | ok | blocked in production | not built | n/a | n/a | none |
| Polygon | ok | partial (known tokens) | ok | blocked in production | not built | not built (done on Ethereum) | not built | none |
| Base | ok | partial (known tokens) | ok | none | not built | n/a | n/a | none |
| BNB Chain | ok | partial (known tokens) | ok | none | not built | n/a | n/a | none |
| Avalanche | ok | partial | partial | partial | not built | not built | not built | none |
| Solana | ok | partial | partial | partial | not built | not built | not built | none |
| Sui | ok | ok | partial | ok | not built | partial | none | none |
| Cardano | ok | ok | ok | partial | not built | ok | ok | none |
| HyperEVM (+ HyperCore) | ok | partial (known tokens) | ok | none | not built | ok (HyperCore) | partial | none |
| Arc | ok (never seen with a non-zero value) | blocked in production | ok (USDC) | blocked in production | not built | n/a | n/a | none |
| Robinhood Chain | ok | blocked in production | partial (native only) | blocked in production | not built | n/a | n/a | none |
| NEAR | ok | ok (15 per page) | partial | ok | partial (not valued) | ok | n/a (inside the staked balance) | none |
| TON | ok | ok | ok | partial | partial (not valued) | partial (shape unverified) | none | none |
| TRON | ok | ok (20 per page) | partial | partial | not built | ok | ok | none |
| Base Sepolia | ok | ok | n/a (test) | ok | not built | n/a | n/a | n/a |
| Ethereum Sepolia | ok | blocked often | n/a (test) | blocked often | not built | n/a | n/a | n/a |
| Arc Testnet | ok | ok | n/a (test) | ok | not built | n/a | n/a | n/a |

"blocked in production" means the public explorer answered the server with a Cloudflare bot challenge (HTTP 403) when checked from the
deployed app on 2026-12-23. The product says `provider_blocked` for that section and never shows an empty list.
NFTs are read for TON and NEAR only (a section of the wallet page, read only, never priced, never in a total, no picture loaded); every other network says that no free source was adopted. DeFi positions (pools, lending, borrowing, vaults) have
no free keyless source that identifies them reliably on any network; the only candidates need a key (see "What a key would add").
THORChain was replaced by TON in the constellation, as asked.

## Part 1. Audit of the ten existing networks

Sample addresses were public, busy accounts. Prices come from DefiLlama (`coins.llama.fi`, keyless). A native balance was compared with a
second, independent RPC where one exists.

### Ethereum
- Balance: public RPC (publicnode). Same value as a second RPC (eth.drpc.org) within 0.001 ETH. ok.
- Tokens: Routescan `erc20-holdings`, keyless tier (2 requests/s, 10,000/day, asks for visible attribution), first page of 25 with decimals. partial: first page only in the portfolio, spam tokens are listed (DefiLlama also prices some of them).
- History: Routescan `txlist`, native transactions only (token transfers not listed). partial.
- **Defect found and fixed in this audit:** `eth.blockscout.com` now answers server requests with a Cloudflare bot challenge (HTTP 403), so tokens and history were failing with `provider_blocked` in production. Ethereum was moved to Routescan; both sections work again (verified with real reads).
- Staking: native ETH staking is not tied to an address that can be read from this data; liquid staking tokens appear as tokens but are not tagged as staking. NFTs, DeFi: not built / none.
- Needs for completeness: a keyed indexer (Alchemy, Etherscan V2, Zerion) for token transfers, NFTs, DeFi positions.

### Base
- Balance: public RPC (`mainnet.base.org`), cross-checked with `base.drpc.org`. ok.
- Tokens: no keyless token list. A curated list of 5 contracts (USDC, WETH, cbBTC, DAI, USDbC) is read by `balanceOf`; each was checked against the contract. partial: other tokens are not seen.
- History: none. Blockscout (`base.blockscout.com`) answers a bot challenge, and Routescan does not support Base ("chain not supported", checked).
- Needs: Alchemy / Etherscan V2 / Zerion key for tokens and history.

### BNB Chain
- Balance: public RPC, cross-checked. ok. Tokens: curated list of 6 (USDT, USDC, WBNB, BTCB, ETH, FDUSD), partial. History: none (BscScan needs a key, Routescan does not support BSC).

### Avalanche
- Balance ok (cross-checked). Tokens and history: Routescan, keyless (2 req/s, 10,000/day, attribution). 25 tokens with decimals, 17 of 26 priced. partial for the same limits as above.
- Staking (P-Chain) is a different chain and is not read. not built.

### HyperEVM and HyperCore
- HyperEVM balance: public RPC. The audit script's "second RPC" for this network is the same host, so it proves nothing; a separate check on a funded contract (WHYPE) against `hyperliquid.drpc.org` returned the same balance from both RPCs (0x27660412b4798557c27de).
- Tokens: curated list (WHYPE, USD₮0, others verified against the contracts). partial. History: none.
- **HyperCore is read separately** through Hyperliquid's public info API (`api.hyperliquid.xyz/info`, keyless): delegations with validator and lock, undelegated staking balance, pending withdrawals (total and count; the API gives no release dates), rewards credited in the last 30 days (shown, not added to the total because the staking balance already includes them) and spot balances. Verified on a real staker address (10,021.89 HYPE delegated, 1 undelegated, 135 pending withdrawal, 489.58 HYPE rewards in 30 days). ok.
- Why the HYPE in staking did not appear before: it lives on HyperCore, not on HyperEVM, so an EVM address balance never contains it.

### Solana
- Balance: public RPC, compared with a second RPC (publicnode): both returned 1,218,890,704,414 lamports, which is the 1,218.8907 SOL the reader shows. ok.
- Tokens: both token programs are queried (SPL Token and Token-2022). The audit address returned 50 token accounts with exact decimals but **no symbols** (names are not read); only 4 of 40 mints were priced. partial.
- History: signatures with time and result, 25 per page with paging; not decoded. partial.
- Stake accounts and DeFi: not built. Needs a keyed indexer (Helius, Zerion) for metadata, decoded history, NFTs.

### Sui
- Balance ok. **Defect found and fixed:** tokens other than SUI were shown in raw units because their decimals were never read. Now each coin's decimals, symbol and name come from its on-chain metadata (`coinMetadata`, batched), amounts stay exact strings (BigInt-safe), and a coin whose metadata is missing stays raw with "unknown decimals" (verified: WBTC 8, USDC 6, WAL 9, suiUSDe 6; ALKIMI has no metadata and stays raw).
- Prices: 15 of 18 coins. History: decoded (calls, balance changes, gas), ok. Staking: `StakedSui` objects read (principal, pool, activation epoch), verified on a real staker; rewards are not read (they need the pool exchange rate). partial.

### Cardano
- Payment address and stake address are both read. The stake address (`stake1...`) gives the stake-account balance (201,546.70 ADA on the audit account), delegation (pool), and withdrawable rewards (verified on real data). Delegation is shown but not added to the balance (it does not move funds); rewards are added. Native assets via Koios `account_assets`. History is hash, block and time only. ok / partial for history.

### Base Sepolia and Ethereum Sepolia
- Base Sepolia: its own engine with Blockscout, verified in production on 2026-12-23 (balance, tokens, history). ok.
- Ethereum Sepolia: balance ok. Its Blockscout instance answers a bot challenge, so tokens and history are often `provider_blocked` (Routescan does not support Sepolia). Marked `limited` in the registry. Test networks are never priced.

## Part 2. New networks

### TON (done)
- Source: TonAPI (`tonapi.io`), keyless, about one request per second, so each reading takes a few seconds (calls are spaced 1.1 s). TON Center v3 is used only to re-read a balance too large for JSON numbers; it answered 429 under rapid use.
- Balance: ok (matches TON Center for the test wallet: 9,984,602,470 nanoTON = 9.98 TON).
- Tokens (jettons): exact balances (BigInt-safe), their own decimals, symbol, name. The test wallet has 152 jettons; 17 flagged `blacklist` by TonAPI are left out, the rest are listed. ok.
- Prices: TON by DefiLlama; jettons by TonAPI rates (25 of the first 40 priced; USD₮ at 0.9989). Total of priced jettons for the test wallet is about $94.5, almost all one verified jetton. ok.
- History: TonAPI events, newest first, with cursor (22 + 21 items over two pages), scam-flagged events left out, token amounts of jetton transfers not shown. partial.
- Staking: nominator pools through `/v2/staking/nominator/{account}/pools`. The test wallet has none and no real staker was found, so the **shape is unverified with real data**. Liquid staking tokens (such as tsTON) appear as jettons, not as staking.
- Swap.coffee Portfolio API: answered without a key (HTTP 200) for the test wallet, but its total was **$5.1 billion** (scam jettons valued at face price), so it is **not used**. Its free-tier terms were not confirmed; the announced 7,200 requests/hour limit is for the Aggregator and Tokens APIs.
- PnL is not shown: transfers and rewards can enter with a cost of zero, which is not economic profit.
- NFTs: see "NFTs on TON and NEAR" below. DeFi: none.

### Arbitrum and Polygon PoS (done, with limits)
- Sources: official/public RPCs (`arb1.arbitrum.io/rpc`, `polygon-bor-rpc.publicnode.com`), chain ids checked (0xa4b1, 0x89) before every first read. Balance ok; Arbitrum cross-checked with a second RPC (same value). Polygon's second RPC did not answer in the audit.
- Tokens: no keyless token list reached. A curated list of 7 contracts per chain (USDC, USD₮0 / USDT0, WETH, ARB or WPOL, WBTC, DAI, bridged USDC.e) read by `balanceOf`; all 14 were checked against the contracts (symbol and decimals). Other tokens are not seen.
- Prices: DefiLlama (`arbitrum:`, `polygon:` prefixes; POL by its CoinGecko id). 8 of 8 priced for the audit addresses.
- History: the Blockscout instances answer a bot challenge from the deployed app, so history is `provider_blocked`. Routescan does not support either chain. Needs a key (Etherscan V2, Alchemy, Zerion) for history, transfers, NFTs.
- Staking: Polygon staking is done on Ethereum (StakeManager) and is not read. Not built.
- Zerion (Arbitrum doc link): needs an API key from a Zerion developer account; no key was created. Not used.

### Arc and Arc Testnet (done, with limits)
- RPCs `rpc.mainnet.arc.io` (chain id 5042) and `rpc.testnet.arc.io` (5042002), same adapter with separate settings.
- **USDC is the native asset.** The native view has 18 decimals and the ERC-20 at `0x3600...0000` has 6. Verified on Arc Testnet: native 548.818247910730444424 and ERC-20 548818247 are the same funds. The portfolio reads the native balance once, labels it USDC, and the ERC-20 at that address is removed from token lists, so the balance is never duplicated.
- Arc Testnet: explorer `explorer.testnet.arc.io` (Blockscout) answered: 11 tokens and 50 transactions in the audit, also from the deployed app. Test assets are never priced and never counted: the screen says "Test network: no market value".
- Arc mainnet: balance read works; no funded address was available, so a non-zero mainnet balance was never read. The explorer `explorer.arc.io` answers a bot challenge, so tokens and history are `provider_blocked`.

### Robinhood Chain (done, with limits)
- Public RPC from the Robinhood docs (`rpc.mainnet.chain.robinhood.com`, rate limited and not meant for production; chain id 0x1237 = 4663, native ETH). Balance verified with a real read (0.2079 ETH for the audit address).
- Tokens and history: `robinhoodchain.blockscout.com` answers a bot challenge, so both are `provider_blocked`. Tokenized stocks and RWAs were **not** verified: no contract list is available and the explorer is blocked. Nothing is assumed about them.
- The docs name Alchemy as the recommended data provider (key required). Not used.

### TON (done)
- Source: TonAPI (`tonapi.io`), keyless, about one request per second, so each reading takes a few seconds (calls are spaced 1.1 s). TON Center v3 is used only to re-read a balance too large for JSON numbers; it answered 429 under rapid use.
- Balance: ok (matches TON Center for the test wallet: 9,984,602,470 nanoTON = 9.98 TON).
- Tokens (jettons): exact balances (BigInt-safe), their own decimals, symbol, name. The test wallet has 152 jettons; 17 flagged `blacklist` by TonAPI are left out, the rest are listed. ok.
- Prices: TON by DefiLlama; jettons by TonAPI rates (25 of the first 40 priced; USD₮ at 0.9989). Total of priced jettons for the test wallet is about $94.5, almost all one verified jetton; the whole address shows about $118 in the deployed app. ok.
- History: TonAPI events, newest first, with cursor (22 + 21 items over two pages), scam-flagged events left out, token amounts of jetton transfers not shown. partial.
- Staking: nominator pools through `/v2/staking/nominator/{account}/pools`. The test wallet has none and no real staker was found, so the **shape is unverified with real data**. Liquid staking tokens (such as tsTON) appear as jettons, not as staking.
- Swap.coffee Portfolio API: answered without a key (HTTP 200) for the test wallet, but its total was **$5.1 billion** (scam jettons valued at face price), so it is **not used**. Its free-tier terms were not confirmed; the announced 7,200 requests/hour limit is for the Aggregator and Tokens APIs.
- PnL is not shown: transfers and rewards can enter with a cost of zero, which is not economic profit.
- NFTs: see "NFTs on TON and NEAR" below. DeFi: none.

### TRON (done)
- Source: TronGrid (`api.trongrid.io`), keyless. It limits requests quickly (HTTP 429 after a few calls from one IP), so calls are spaced 1.1 s and a reading takes several seconds. An optional free key from the TRON developer portal can be put in `TRONGRID_API_KEY` (server environment only); none is set.
- Addresses: base58check validated in the client and the server (own SHA-256, tested against the reference); the `41...` hex form that transactions use is converted to `T...`.
- Balance: exact sun. An account never activated is a real zero; a number above 2^53 is refused rather than shown inexact. ok.
- Tokens: TRC-20 (balance map plus `/v1/trc20/info` for decimals, symbol, name) and TRC-10 (`/v1/assets/{id}`), twenty per page with a cursor (the audit address has 270 TRC-20 contracts, mostly spam). Unknown decimals stay unknown. TRC-10 assets are not priced.
- History: TronGrid transactions started by or sent to the account, newest first, with cursor. TRC-20 transfers received are not listed. partial.
- Staking (Stake 2.0), verified on a real staker (`TT2T17...`): own stake 20,329,621.67 TRX, delegated to others 187,482,220.55 TRX, unwithdrawn voting rewards 16,395,377.92 TRX; bandwidth and energy limits and use. The `TRON_POWER` entry is the voting weight of the same stake and is not added. The delegated amount is larger than the own stake, so it cannot be a subset of it; it is listed as a separate line. TRX delegated *to* the account is not the account's funds and is not listed.
- Bandwidth and Energy are shown on the wallet page as "used of limit", and are not part of the total.
- Prices: DefiLlama (`coingecko:tron`, `tron:` prefix). 2 of 21 tokens priced for the audit address; the rest are not priced.

### NEAR (done)
- Sources, all keyless: RPC (`rpc.mainnet.fastnear.com` first, `rpc.mainnet.near.org` as fallback; the second throttled the build environment with HTTP 429 after a burst), FastNEAR account index (`api.fastnear.com`: fungible tokens, staking pools), NearBlocks (`api.nearblocks.io`: transactions, spaced one per second).
- Accounts: names (`root.near`) and 64-hex implicit accounts, lowercase only, validated in the client and the server. A plain word is not guessed to be NEAR; the user chooses the network.
- Balance: exact yoctoNEAR (24 decimals), the whole account balance including the part reserved for storage. An account that does not exist is a real zero (the network's own UNKNOWN_ACCOUNT answer); any other error is a failure.
- Tokens: FastNEAR lists contracts and balances; each contract's `ft_metadata` gives decimals, symbol, name (a silent contract leaves unknown decimals). Fifteen per page.
- History: NearBlocks `txns-only`, newest first, page cursor; deposits only when the source gives an exact string. Token transfers made by contracts are not listed separately.
- Staking, verified on a real account (`astrostakers.near`): 358,387.417428893176199769074 NEAR staked in `astro-stakers.poolv1.near`, read from the pool contract. Rewards accrue into the staked balance, so none is listed on its own.
- Prices: DefiLlama (`coingecko:near`, `near:` prefix). 8 of 15 tokens priced for the audit account.
- NFTs: see "NFTs on TON and NEAR" below.

## NFTs on TON and NEAR (read only)

A new section of the wallet page (and of the single-address view), served by `section=nfts` of the existing network endpoint (no new serverless function). It lists what an address holds, says what it could not read, and gives **no price**: no free source of reliable NFT values was found, so NFTs are never added to a total and the screen says so. No picture, animation or media link is carried to the screen (a token's media is a link chosen by whoever minted it, and on NEAR it can be megabytes of inline data). Text from token metadata is cleaned and shown as plain text.

- **TON.** Source: TonAPI `GET /v2/accounts/{account}/nfts?limit=25&offset=n&indirect_ownership=false`, keyless, spaced one call per second. Each item keeps its NFT address as identity (the `index` field of a TON NFT can exceed 2^53 and is not exact in JSON, so it is not used), its collection and name, and the source's own flag: `whitelist` is shown as "flagged as verified by the source", `graylist` and `none` as "not flagged as verified" (this is the absence of a flag, not a warning), and `blacklist` items are left out and counted ("items the source flags as scam and leaves out"). Real read of the test wallet: four pages of 25 asked, 88 listed, 12 flagged and left out, 62 different collections; the full list the API returned on a single 1,000-item call was 254 (95 whitelist, 47 graylist, 43 none, 69 blacklist).
- **NEAR.** Sources: FastNEAR `GET /v1/account/{account}/nft` lists the NFT contracts the account has touched (it does not say what is held now); each contract is then asked, through the public RPC, `nft_supply_for_owner` (what the account holds now), `nft_metadata` (its name) and `nft_tokens_for_owner` (the first 5 tokens). Four collections per page, with a cursor. A contract that is not a standard NFT contract (the audit account has `comic.paras.near`, `x.paras.near` and `engineart.near` in that state) or whose answer is too large is listed as **unreadable, which is unknown and not zero**. Real read of the account `near`: three pages of four collections; counts such as 3, 1, 4, 1, 1 and 16 (5 listed) were returned by the contracts themselves.
- **Not covered.** Every other network: Blockscout's NFT endpoints exist for Arc Testnet and Base Sepolia but were outside this step; Solana, Sui, Cardano, TRON and the EVM mainnets need a keyed indexer or a reachable explorer. Collections of more than 5 tokens on NEAR list only 5. Marketplace data (floor prices, listings) needs keys and is not used.
- Code: `server/networks/nfts.ts`, `src/shared/nfts.ts` (which networks have a source), `NftsSection` in `src/features/network/NativeAccount.tsx`. Tests: `tests/chains/nfts.test.tsx` (the response shapes are those the real services answered; they prove how answers are read, and the real reads above prove the sources).

## Common findings

- Several keyless indexers now block server traffic (Cloudflare bot challenge, HTTP 403): `eth.blockscout.com`, `base.blockscout.com`, and the Blockscout instances of Arbitrum, Polygon, Robinhood Chain and Arc mainnet when probed from the build environment. Arc Testnet's explorer (`explorer.testnet.arc.io`) and Base Sepolia's answered. A server on another network may see different results, so each section reports `provider_blocked` honestly instead of an empty list.
- Routescan supports Ethereum (1) and Avalanche (43114) only among the networks checked (not Sepolia, Base, BSC, HyperEVM, Arbitrum, Polygon, Optimism, Arc, Robinhood).
- No keyless source identifies DeFi positions (pools, lending, vaults) reliably on any network, and the totals of aggregators that do (Swap.coffee) were inflated by scam tokens.

## What a key would add (not used: no key was created or requested)

- Zerion (portfolio, DeFi positions, NFTs, many chains): needs an API key from a Zerion developer account.
- Alchemy / Etherscan V2 / Helius: tokens, transfers, NFTs and decoded history for EVM chains and Solana.
- A key for TonAPI lifts the rate limit.
Adding any of them is a decision for the owner of the project (an account and a secret in the server environment).

## Production checks (deployed app, 2026-12-23)

- TON, TRON, NEAR, Arbitrum One and Arc Testnet were looked up through the Wallets screen on a phone-sized browser: every one returned a value and rows, with no failed reading and no console error. NEAR showed a horizontal overflow of the lookup card (a wide table inside a grid cell); the cell was given `min-w-0` afterwards and checked again.
- The API sections were read from the deployed app for TON (balance, jettons, history), TRON (balance, tokens, history, positions of a real staker), NEAR (balance, tokens, history, positions of a real staker), Arc Testnet (balance, tokens, history), Arbitrum and Polygon (balance, tokens). The blocked sections are listed in the matrix.

## Still open

1. NFTs for the other networks (Blockscout answers for Arc Testnet and Base Sepolia; the rest needs a key or a reachable explorer), a count of NFTs in the portfolio summary, and paging past 5 tokens per NEAR collection.
2. DeFi positions: needs a key (Zerion or similar) or a protocol-by-protocol reader; not started.
3. A funded Arc mainnet address and a real TON staker to verify those two shapes.
4. History for Base, BNB, HyperEVM, Arbitrum, Polygon, Arc and Robinhood Chain: needs a keyed indexer, or a reachable explorer.
5. Solana: names of tokens and decoded history; stake accounts.
6. Optional keys, each a decision for the project owner: TronGrid, TonAPI, Zerion, Etherscan V2 / Alchemy.
