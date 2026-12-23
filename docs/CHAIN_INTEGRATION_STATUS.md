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

## Matrix (state on 2026-12-23)

| Network | Balance | Tokens | Prices | History | NFTs | Staking | Rewards | DeFi |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ethereum | ok | partial | ok | partial | not built | n/a (see note) | n/a | none |
| Base | ok | partial | ok | none | not built | n/a | n/a | none |
| BNB Chain | ok | partial | ok | none | not built | n/a | n/a | none |
| Avalanche | ok | partial | partial | partial | not built | not built | not built | none |
| Solana | ok | partial | partial | partial | not built | not built | not built | none |
| Sui | ok | ok | partial | ok | not built | partial | none | none |
| Cardano | ok | ok | ok | partial | not built | ok | ok | none |
| HyperEVM (+ HyperCore) | ok | partial | ok | none | not built | ok (HyperCore) | partial | none |
| Base Sepolia | ok | ok | n/a (test) | ok | not built | n/a | n/a | n/a |
| Ethereum Sepolia | ok | partial | n/a (test) | partial | not built | n/a | n/a | n/a |
| TON | ok | ok | ok | partial | not built | partial (unverified shape) | none | none |
| Arbitrum | not started | not started | not started | not started | not started | not started | not started | not started |
| Polygon | not started | not started | not started | not started | not started | not started | not started | not started |
| Arc | not started | not started | not started | not started | not started | n/a | n/a | not started |
| Robinhood Chain | not started | not started | not started | not started | not started | n/a | n/a | not started |
| NEAR | not started | not started | not started | not started | not started | not started | not started | not started |
| TRON | not started | not started | not started | not started | not started | not started | not started | not started |
| Arc Testnet | not started | not started | not started | not started | not started | n/a | n/a | n/a |

NFTs are not read for any network yet: no section for them exists in the product. DeFi positions (pools, lending, borrowing, vaults)
have no free keyless source that identifies them reliably on any network; the only candidates need a key (see "What a key would add").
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
- HyperEVM balance: public RPC. The "second RPC" in the audit is the same host, so this one is **not** independently cross-checked.
- Tokens: curated list (WHYPE, USD₮0, others verified against the contracts). partial. History: none.
- **HyperCore is read separately** through Hyperliquid's public info API (`api.hyperliquid.xyz/info`, keyless): delegations with validator and lock, undelegated staking balance, pending withdrawals (total and count; the API gives no release dates), rewards credited in the last 30 days (shown, not added to the total because the staking balance already includes them) and spot balances. Verified on a real staker address (10,021.89 HYPE delegated, 1 undelegated, 135 pending withdrawal, 489.58 HYPE rewards in 30 days). ok.
- Why the HYPE in staking did not appear before: it lives on HyperCore, not on HyperEVM, so an EVM address balance never contains it.

### Solana
- Balance: public RPC. Not cross-checked in this audit. ok.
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
- NFTs: TonAPI has `/accounts/{id}/nfts` (answered); no NFT section exists in the product yet. DeFi: none.

### Arbitrum, Polygon, Arc, Robinhood Chain, NEAR, TRON, Arc Testnet
Not started in this run. See "Next steps" below for the order, the sources that answered in the first checks, and what each needs.

## Common findings

- Several keyless indexers now block server traffic (Cloudflare bot challenge, HTTP 403): `eth.blockscout.com`, `base.blockscout.com`, and the Blockscout instances of Arbitrum, Polygon, Robinhood Chain and Arc mainnet when probed from the build environment. Arc Testnet's explorer (`explorer.testnet.arc.io`) and Base Sepolia's answered. A server on another network may see different results, so each section reports `provider_blocked` honestly instead of an empty list.
- Routescan supports Ethereum (1) and Avalanche (43114) only among the networks checked (not Sepolia, Base, BSC, HyperEVM, Arbitrum, Polygon, Optimism, Arc, Robinhood).
- No keyless source identifies DeFi positions (pools, lending, vaults) reliably on any network, and the totals of aggregators that do (Swap.coffee) were inflated by scam tokens.

## What a key would add (not used: no key was created or requested)

- Zerion (portfolio, DeFi positions, NFTs, many chains): needs an API key from a Zerion developer account.
- Alchemy / Etherscan V2 / Helius: tokens, transfers, NFTs and decoded history for EVM chains and Solana.
- A key for TonAPI lifts the rate limit.
Adding any of them is a decision for the owner of the project (an account and a secret in the server environment).

## Next steps, in the requested order

1. Arbitrum and Polygon: the public RPCs answer (chain ids 0xa4b1 and 0x89). No keyless indexer reached from the build environment; balance and a curated token list are possible now, history and NFTs need a key.
2. TRON: TronGrid (`api.trongrid.io`), account, TRC-20, resources, staking v2 and rewards, to be probed.
3. NEAR: RPC and FastNEAR / nearblocks, to be probed.
4. Robinhood Chain (chain id 4663), Arc (5042) and Arc Testnet (5042002): RPCs for Arc answer; Robinhood's RPC host must be read from its documentation; Arc native USDC has 18 decimals natively and 6 as ERC-20 (same funds, never add both).
