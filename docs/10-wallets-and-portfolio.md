# Wallets: portfolio, followed addresses, planets and identity

This document is for whoever continues the project, with or without the history of any chat. It says what exists, why, where it is,
what it rests on, how to run and check it, and what is missing.

## What Wallets is

Wallets opens on the **portfolio**: the estimated value of the public addresses a person follows, across networks. It is about those
addresses only. What a whole network is doing is on the Networks pages (docs/09), and the two are never mixed: the network code does not
import the portfolio (except one component that lists the followed addresses by name), and the portfolio never reads network statistics.

Two ways in, with the same weight (`src/features/portfolio/AccessModes.tsx`):

1. **Connect a wallet.** The extension only tells Meridian which public addresses it has. The person chooses which to follow and on
   which networks. Being connected on one network never means the others were read.
2. **Look up a public address.** No extension, no connection, no signature. Paste an address, choose the network(s), read. An EVM
   address does not say which network, so the person chooses (or takes "all the main EVM networks"). Solana, Sui and Cardano fix the
   family. The result can be followed, and what it read is kept (no second read).

Nothing asks for a seed phrase, a key or a signature, and nothing sends a transaction. The Assistant only reads.

## Followed addresses (`store.ts`)

- Kept in this browser (`localStorage`, key `meridian-portfolio-v1`), validated again on load. No server storage of anyone's addresses.
- One entry per `family:address` (EVM lower-cased). Typing an address that is also connected is the same entry; following it again only
  adds networks. Up to 12.
- `origin` (`connected` | `manual`), `included` (counted in the portfolio or not), `networks` (the ones it is read on), a name.
- On screen the state is told apart: connected now (the extension currently shares it), was connected, public address, not in the total.
- Only networks whose reading is really implemented are offered (registry state `active` or `limited`).

## Readings, refresh and "last good" (`reads.ts`, `refresh.ts`, `usePortfolio.ts`)

- Every address on every network has three sections: balance, tokens, positions. Each keeps its **last good data with its time**, and what the
  latest attempt did. A failed refresh never replaces good data and never makes a balance zero: the screen shows the old data marked with its
  time and the reason (timeout, rate limit, unavailable) and offers "Try again". Persisted (`meridian-reads-v1`), re-validated on load.
- Pacing: at most 4 reads at once for the page; the same pair is never read twice at once; a pair read less than 20 s ago is not read again; a
  failed pair can be retried after 5 s. Opening the page reads only pairs never read or older than 10 minutes, once per visit.
- Prices: DefiLlama's price API, one request per network; quotes merged, kept for an hour, never used after; test networks are never priced.
- Snapshots (`snapshots.ts`, `meridian-snapshots-v1`) are the only history: at most one per 30 minutes per set of included addresses, taken when a batch
  of reads finishes. Nothing is reconstructed backwards; the history starts at the first reading and has gaps wherever the page was not opened.
- Changes between two snapshots separate **quantity** (funds in or out) from **price**; a movement is reported only when the places involved were
  read completely both times; a line that vanished while its source failed is "lookup failed", not an exit; stale readings confirm nothing.

## Consolidation (`engine.ts`)

One line per asset on one network and layer, with the addresses that hold it inside. Staking and HyperCore balances are separate lines. An amount that
is already inside another line (Cardano delegation, staking rewards already credited) is shown and not counted. Test networks and assets
without a trusted price (no price, confidence under 0.8, lookup failed) have no value and are not in the total; they are listed, never as zero.
Exposure is by family (native, its wrapped form, known stablecoins by contract) and never calls a stablecoin safe. DeFi positions are not read.

## Sources (all free, no key)

| Data | Source | Notes |
|---|---|---|
| Balances, tokens, activity | per network, see docs/08 | Base, BNB, HyperEVM: balance plus a short list of known tokens (`server/networks/curated.ts`, checked live by `scripts/verify-curated-tokens.ts`) |
| Prices | DefiLlama `coins.llama.fi` | an estimate, not a quote to trade at |
| HYPE staking, HyperCore spot | Hyperliquid info API | HyperCore is not the HyperEVM: the balance of an EVM address never contains staking. Pending withdrawals come as a total without dates |
| Sui staking | Sui GraphQL, `StakedSui` objects | rewards not read |
| Cardano delegation, rewards | Koios `account_info` | stake account covers every address of the stake key; delegation is not added (it does not move funds), available rewards are |
| Cardano stake addresses (`stake1...`) | Koios `account_info`, `account_assets`, `account_txs` | validated by checksum; read as the whole stake account |

Server: `GET /api/network/account?network=&section=balance|tokens|activity|positions|prices|network|apps` (one function, the host allows 12). Each section accepts
only its own parameters; addresses are validated for the network's family on the server too; an unknown parameter is refused. Limit per client IP:
`NETWORK_RATE_LIMIT_PER_MINUTE` (default 240, at most 1200), because a portfolio reads many sections at once. No log line carries an address.

## Pages and navigation

`/wallets` portfolio · `/wallets?wallet=<id>[&network=<key>]` one address (value, distribution, assets, staking, coverage, transactions, explorer) · `/wallets?asset=<key>` one asset
· `/wallets?view=address` the older single-address view (also reached by any link that carries `finding` or `q`) · `/networks`, `/networks/<key>` (docs/09).
Planets (`features/planets`): sun = Web3, one planet per network, size by share with a floor easy to touch, test networks dashed on the outer orbit, a short
zoom before the page opens (skipped with reduced motion), a wrapping set of circles on narrow screens. Planet to network page to address page keeps the network.

## Identity

Light theme: sea-green, every text colour at least 4.5:1 on the page and on cards (a test reads the CSS). Dark theme: neutral; on a network page, an address read on it and its
assets, that network's colours (`src/shared/networkTheme.ts`, the one place; the accent is lifted toward white only as far as needed for 4.5:1).

## Assistant (`ask.ts`, `AskPortfolio.tsx`)

Fixed rules, no model, nothing leaves the browser. Scope: all counted addresses or one. Questions: biggest network, biggest assets, staking (also on a named network), what changed,
concentration, why the total changed, how much in this wallet, how wealth spreads across wallets, assets on more than one network, which wallet has most exposure to an asset.
Each answer names the addresses it uses and the ones left out, says what it rests on and what it cannot tell, marks estimates. Addresses not counted never enter.

## Run, check, deploy

```
bun install
bun run dev            # app + API on http://localhost:5173
bun run lint && bunx tsc --noEmit && bun run check:api && bun run check:i18n && bun test && bun run build
bun run scripts/verify-network-stats.ts     # real, read-only: every network's figures
bun run scripts/verify-curated-tokens.ts    # real, read-only: the known tokens against their contracts
```
Deploy: Vercel builds `main` from GitHub (framework Vite, `bun run build`, output `dist`). Keep `api/` at 12 functions. Required env: none. Optional: see README.

## Verified with real data (2026-12-20)

Look-ups from the browser with no extension: an EVM address on Ethereum and Base (about $14.6K), a Solana address (about $147K), a Sui address, a Cardano stake address
(about $26.8K); followed, consolidated ($188,881 in one run, equal to the sum of the four look-ups), opened on its own page, and navigated to the network page and back. Staking read
with non-zero real data for HYPE (HyperCore), Sui and Cardano. The sources fail sometimes (Ethereum token lists time out for very active addresses): the screen then says so.

## Limits and what is missing

- No push alerts or background watching: there is no server that watches. Changes are told when the page reads again.
- DeFi positions (lending, pools) are not read; funds in protocols may be missing from the total.
- Base, BNB, HyperEVM see only known tokens; other tokens are not seen. Governance tokens are not classified.
- History and followed addresses are per browser (no sync between devices, lost if the browser data is cleared).
- Pending HYPE withdrawals have no release dates in the source.
- Prices are estimates from one free source; a token it does not know has no value.
- The caches are in memory per serverless instance.

## Evaluation of other networks (not added)

Probed on 2026-12-20 from the build environment: Polygon (chain 0x89), Arbitrum (0xa4b1), Gnosis (0x64), Linea (0xe708), opBNB (0xcc) all answer `eth_chainId` on a public JSON-RPC, so
the balance and a known-token list are feasible with the existing EVM reader. Their Blockscout instances (Polygon, Arbitrum, Gnosis) answered 403 (bot challenge) from this environment, Linea's
explorer did not answer JSON and opBNB had no instance found: no keyless history or token list was verified for any of them. Adding them would need, per network: a logo and registry entry, a
curated token list checked against the live contracts, price keys in DefiLlama, an explorer link, and tests. Recommendation: Arbitrum and Polygon first (largest token coverage on DefiLlama prices), balance
and known tokens only, labelled as such; decide only after probing a history source from the deployed environment. Nothing was added.
