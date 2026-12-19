# Network intelligence

Meridian has two kinds of reading, and they never mix.

| | Wallet intelligence | Network intelligence |
|---|---|---|
| About | one public address on one network | a whole blockchain |
| Keyed by | network + address | network (and a section) |
| Needs a wallet | an address (connected or looked up) | nothing |
| Where | Dashboard, Wallets, Projects, Alerts, Discover, Assistant | Networks (`/networks`, `/networks/<network>`) |
| Label on screen | "One address" | "Whole network" |

A wallet with few transactions says nothing about the network, and a quiet network says nothing about a wallet. The network code has no
address anywhere: `GET /api/network/account?network=<key>&section=network|apps` refuses an address, a cursor or any other parameter, and
`server/networkStats/` and `src/features/networks/` import nothing from the wallet engine, the intelligence engines or the reasoning engine
(tests check it). The intelligence and reasoning engines do not read network figures either, so a model cannot restate or invent them.

## Navigation

Overview (`/networks`: a small sun for Web3 and one planet per chain, each with its own logo, kind and state, no figures) → page of one
network (`/networks/<key>`: architecture, native asset, network activity, applications, sources) → "Inspect an address on <network>" opens the
Wallets lookup on that network (a separate view) → "About <network>" in the wallet bar and "All networks" return. The wallet bar is hidden
on network pages. The planets are only a way to navigate. There is no 3D and no animation. EVM is a tag, not a reason to merge networks.

## What each network gives, from free keyless sources (checked live, 2026-12-19)

| Network | Network activity | Applications |
|---|---|---|
| Ethereum | sampled block rates and gas price (RPC); daily transactions, active accounts, total, utilization (Blockscout) | value locked, exchange volume (DefiLlama) |
| Ethereum Sepolia | same as Ethereum | none (test network) |
| Base Sepolia | daily transactions, active accounts, total, utilization (Blockscout) | none (test network) |
| Base | sampled block rates and gas price (RPC) | value locked, exchange volume |
| Avalanche C-Chain | sampled block rates and gas price (RPC) | value locked, exchange volume |
| BNB Smart Chain | sampled block rates and gas price (RPC) | value locked, exchange volume |
| HyperEVM | sampled block rates and gas price (RPC) | none: DefiLlama's "Hyperliquid L1" does not separate HyperEVM from HyperCore |
| Solana | non-vote transactions per second over the last hour of samples; running total (RPC) | value locked, exchange volume |
| Sui | transactions per second and in about a day, derived from the network's own counter between checkpoints; running total (GraphQL) | value locked, exchange volume |
| Cardano | transactions per epoch, the running epoch marked partial (Koios) | value locked, exchange volume |

Not available anywhere: unique active addresses with one definition on every chain (no free source). Active accounts exist only where
Blockscout publishes them, with Blockscout's own definition, and are never compared across chains.

## What every metric carries

Value (exact text), basis (observed by the source, derived by Meridian from observed numbers, estimated only if the source says so),
period (window with its real seconds, UTC day, epoch, since genesis, point), source, retrieval time, coverage (complete, sample with its size,
partial period), caveats (codes: not unique users, recent sample only, failed transactions counted, current period incomplete, source's own
definition, third-party labels, value locked is not usage, votes included or excluded, not comparable), and freshness:

- **current**: read now or within the cache time (45 s for live samples, 15 min for applications).
- **partial**: the period is still running (today, the running epoch).
- **stale**: the source failed; this is the last good reading, kept for up to 6 h, with its own time.
- **unavailable** / **rate-limited**: no value, with the reason. Never zero.

"No source" (nothing free and defensible), "source failed", "rate limited" and "window too short" are different reasons and are shown as such.

## Source facts and limits

- **Public JSON-RPC** (Base, Ethereum, Ethereum Sepolia, Avalanche, BNB, HyperEVM): one request for the head, then batches of the newest blocks
  (60 Base, 30 Ethereum, 40 Avalanche and BNB, 10 HyperEVM). Public nodes sit behind several backends and some blocks come back empty, so the empty
  ones are asked again (at most twice); only the longest run of consecutive blocks is used and its length is shown. Calls to one node are spaced
  by 0.9 s because bursts are throttled (observed 429 on Base). Block timestamps are whole seconds, so a sample spanning less than 3 s gives no rate.
- **Blockscout** (Ethereum, Ethereum Sepolia, Base Sepolia): `/api/v2/stats` and the stats service lines `newTxns` and `activeAccounts`, 15 days.
  Base mainnet's Blockscout answers scripts with a bot challenge, so Base has no daily series.
- **Solana RPC**: `getRecentPerformanceSamples` (60 one-minute samples) and `getTransactionCount`.
- **Sui GraphQL**: `checkpoint { networkTotalTransactions timestamp }` at the head, 20,000 checkpoints back and about a day back. The window used is
  reported from the real timestamps.
- **Koios**: `/tip` and `/epoch_info` (7 epochs). Public tier: 5,000 requests per day.
- **DefiLlama**: `/v2/chains` and `/overview/dexs/<Chain>`. Names and totals are theirs. Their terms and limits were not checked beyond the fact that
  the API answers without a key.
- Request volume: one page load of a network reads each source once (the cache and a single flight protect the sources from repeated visits);
  the applications section is read only when the page is opened and cached 15 minutes. No key is used or exposed.

## What this does not do

No rankings, scores or comparisons between networks: definitions, windows and coverage differ and are shown on each figure. No inference of
adoption from calls or transaction counts. No figure is generated by a model. No persistence: caches are per server instance.

`scripts/verify-network-stats.ts` reads every network from the real sources and prints what was obtained and what was not.
