# Wallet Intelligence V1

The first working version of Meridian's data layer: a connected wallet shows its real Base Sepolia data. This document
describes what was built, how it works, what was verified about each provider, how to run it, and what it does not do.

Scope: **Base Sepolia only (chain id 84532), read only.** No signing, no transactions, no prices, no mainnet.

## 1. Architecture and data flow

```
Wallet (ConnectKit, read only)
   |  address + chain id
   v
Frontend                                     src/features/wallets, src/features/dashboard
   hook  useWalletOverview  (TanStack Query)
   service  src/services/wallet.ts  ->  typed calls, no provider code
   |  GET /api/wallet/...
   v
Meridian API                                 api/wallet/*.ts  (thin Vercel wrappers)
   createWalletHandler: GET only, rate limit, strict query validation, safe errors
   |
   v
Data Engine                                  server/engine/*
   engine.ts       sections, cache, partial results (one failing source never hides another)
   cache.ts        TTL cache, single flight, short error cache
   cursor.ts       validated pagination cursors
   normalize/*     provider JSON -> Meridian types (validation, cleaning, dedupe, classification)
   |                 |
   v                 v
RPC adapter       Indexer adapter            server/engine/rpc.ts, providers/blockscout.ts
(native balance)  (tokens, transactions, token transfers)
   |                 |
   v                 v
Base Sepolia RPC  Blockscout (Base Sepolia)
```

Rules the code follows:

- **No blockchain or provider call in a React component.** Components call hooks, hooks call `src/services/wallet.ts`,
  the service calls the Meridian API.
- **Providers are adapters.** The engine depends on two small interfaces (`RpcPort`, `BlockscoutPort`). The normalizers
  turn provider JSON into the types in `src/shared/wallet.ts`. Replacing Blockscout means writing a new adapter and a new
  normalizer; the engine, the API contract and the screens do not change.
- **Shared code is pure.** `src/shared/*` (address validation, exact amount formatting, response types, activity
  ordering) has no React, no DOM and no environment access, so the server and the browser use the very same functions.
- **Amounts are exact.** Raw quantities travel as digit strings and are handled as `bigint`. No floating point is used
  for a blockchain quantity. Text for people is produced by cutting digits (never rounding up), with locale separators.
- **No prices anywhere.** There is no price, fiat value, total or performance field in any type or response.

## 2. What the user sees

| Page | Route | Content |
|---|---|---|
| Dashboard | `/dashboard` | Wallet (short address), network, native ETH balance, number of tokens found, the 5 latest activity rows, link to Wallets |
| Wallets | `/wallets` | Identity and explorer link, refresh, native balance, token holdings, recent activity with direction and status, "load more" for tokens and activity, sources and time of the last update |
| Projects, Alerts, Discover, Assistant | `/projects`, `/alerts`, `/discover`, `/assistant` | Unchanged placeholders, now reachable by URL |
| Anything else | any other path | "Page not found" with a link to the dashboard. `/` redirects to `/dashboard` |

States, all explicit: disconnected, unsupported network (with a "Switch to Base Sepolia" wallet request, which is a network
switch and not a transaction), loading, refreshing (old data stays visible), ready, empty (wallet with no tokens or no
history is **not** an error), partial (one section failed, the others are shown and the missing one is named) and
full error (every source failed, with a retry button).

Routing is a small History API router (`src/app/router.tsx`, no dependency). The URL is the single source of truth, so
refresh, back and forward work, and links are real anchors. `vercel.json` rewrites every non API path to `index.html`.

## 3. API

Base path `/api/wallet`. All endpoints are `GET`, return JSON, send `Cache-Control: no-store`, and accept only these query
parameters: `address` (required), `chain` or `chainId` (optional, must be `base-sepolia` or `84532`), `refresh`
(`1`/`true`/`0`/`false`) and, where listed, `cursor`. Any other or repeated parameter is a 400.

| Endpoint | Returns |
|---|---|
| `GET /api/wallet/overview?address=` | `WalletOverview`: `nativeBalance`, `tokens` and `activity` sections, each with its own status |
| `GET /api/wallet/balance?address=` | `Section<NativeBalance>` |
| `GET /api/wallet/tokens?address=&cursor=` | `Section<TokensData>` (first page, or the page named by `cursor`) |
| `GET /api/wallet/transactions?address=&cursor=` | `Section<ActivityData>` (merged transactions and ERC-20 transfers, newest first) |

Contracts live in `src/shared/wallet.ts`. In short:

```ts
type Section<T> =
  | { status: 'ok';    source: 'rpc' | 'blockscout'; fetchedAt: string; cached: boolean; data: T }
  | { status: 'error'; source: 'rpc' | 'blockscout'; fetchedAt: string; cached: boolean; error: { code; message } }

NativeBalance { symbol: 'ETH'; decimals: 18; raw: string; formatted: string }
TokenHolding  { standard: 'ERC-20'; contract; name|null; symbol|null; decimals|null; raw; formatted|null;
                logoUrl|null; flags: ('missing-metadata' | 'possible-spam')[] }
TokensData    { items; dropped; complete; nextCursor|null }
ActivityItem  { id; hash; timestamp|null; blockNumber|null; from|null; to|null;
                direction: 'incoming' | 'outgoing' | 'self' | 'other';
                kind: 'native-transfer' | 'token-transfer' | 'contract-call' | 'contract-creation' | 'unknown';
                status: 'success' | 'failed' | 'pending' | 'unknown';
                asset: { type: 'native' | 'token'; symbol|null; contract?; decimals|null; raw; formatted|null } | null;
                method|null; explorerUrl }
ActivityData  { items; dropped; complete; nextCursor|null; warnings }
WalletOverview { chain; address; generatedAt; nativeBalance; tokens; activity;
                 notes: { testnet: true; noPrices: true; historyMayBeIncomplete: true } }
```

Errors always have the shape `{ "error": { "code": "...", "message": "..." } }`. The message is a fixed safe sentence for the
code; it never contains provider text, URLs, keys or stack traces.

| HTTP | `error.code` | When |
|---|---|---|
| 400 | `invalid_address` | Missing or malformed address, or a mixed case address with a bad checksum |
| 400 | `unsupported_chain` | `chain` or `chainId` is anything but Base Sepolia |
| 400 | `invalid_parameter` | Unknown or repeated parameter, bad `refresh`, undecodable or unsafe `cursor` |
| 405 | `method_not_allowed` | Any method but GET (`Allow: GET`) |
| 429 | `rate_limited` | More than 60 requests per minute from one client (`Retry-After` is set) |
| 502 / 503 / 504 | `provider_unavailable`, `provider_bad_response`, `provider_blocked`, `provider_rate_limited`, `provider_timeout`, `provider_disabled` | The single source behind the endpoint failed. For `overview`, only when **all three** sections failed |
| 500 | `internal_error` | Unexpected failure (only the error kind is logged) |

A partial overview is **HTTP 200**: the failed section carries `status: "error"` and its code, the others carry data.

### Pagination

`tokens` and `transactions` return `nextCursor` when more rows exist. The cursor wraps the indexer's own "next page"
parameters in base64url. It is validated on the way in (short plain keys and values only) and is only ever appended to a
URL the server builds, so it cannot change a host or a path. Each page reads **up to 50 rows of each indexer list**. For
activity there are two lists (transactions and ERC-20 transfers); the response merges them, drops the duplicate row when a
plain token send appears in both, and keeps one cursor for both lists. Older pages can interleave in time with newer
ones, so the client merges by id and sorts newest first. `complete: false` means more history exists, or part of it
failed to load; indexed history may also lag the chain head.

## 4. Providers and verified limits

Verified on 2026-12-16 from this environment by real requests, unless a row says otherwise. No account, key or paid plan
was created or used.

| Source | Used for | Verified |
|---|---|---|
| **Base Sepolia public RPC** `https://sepolia.base.org` | Native ETH balance (`eth_getBalance`) | Answered in about 115 ms. Base's documentation calls the public endpoints free, rate limited, best effort and **not suitable for production**. Measured: `eth_getLogs` is limited to a 200 block range (not used by V1). Override with `BASE_SEPOLIA_RPC_URL` |
| **Blockscout public instance** `https://base-sepolia.blockscout.com/api/v2` | Tokens (`/addresses/{a}/tokens?type=ERC-20`), transactions (`/addresses/{a}/transactions`), ERC-20 transfers (`/addresses/{a}/token-transfers?type=ERC-20`) | **Works without a key** (HTTP 200 on all four calls, for a real wallet and for a never used address, which returns empty lists). Pagination through `next_page_params` verified. Response headers `x-ratelimit-limit: 150` with a `x-ratelimit-reset` of about 290,000 (milliseconds, so a window of roughly 5 minutes per client IP); the exact policy is not published. Invalid addresses answer 422 |
| Blockscout central API `https://api.blockscout.com/84532/api/v2` | Optional, only when `BLOCKSCOUT_API_KEY` is set | Without a key it answers 402. Documentation (read in the audit): free key, 5 requests per second and 100,000 credits per day, Base Sepolia included on the free plan. **Not exercised, because it needs a key** |

What is **not** verified:

- **Blockscout's terms for third party use of the public instance, and for commercial use.** The research quota was
  exhausted, so this could not be read. Blockscout's documentation warns that public explorer hosts sit behind bot
  protection and may answer scripted requests with a 403 challenge. It did not happen in these tests, and could from
  other networks (for example a hosting provider's shared IPs). Because the terms are unclear, **the app does not depend on
  Blockscout silently**: the balance works without it, every Blockscout section says clearly when it is unavailable
  (`provider_blocked`, `provider_rate_limited`, `provider_disabled`), the screens name the source, and
  `BLOCKSCOUT_ENABLED=false` turns it off. Before a public launch, read Blockscout's terms and decide between the free
  key and another indexer.
- **Alchemy** is not integrated. Its free plan terms for a public commercial app were never verified. If it is added later it
  needs a new adapter and a new normalizer, behind the same `BlockscoutPort` style interface.

Cost of this version: **$0**.

Three Blockscout calls per uncached wallet view (tokens, transactions, transfers) at about 150 requests per window means
one shared IP can serve roughly 50 uncached wallet views per window. The cache and the per client rate limit exist to stay
far below that. A free key raises the headroom.

## 5. Cache

`server/engine/cache.ts`, keyed by `chainId:address:section[:cursor]` (addresses lower cased, so one wallet is one entry).

| Data | Lifetime | Notes |
|---|---|---|
| Native balance | 15 s | |
| Tokens | 60 s | |
| Activity | 30 s | |
| A provider error | 10 s | So an outage is not hammered. A retry after 10 s calls the provider again |

- **Single flight:** simultaneous requests for the same key share one provider call.
- **Refresh:** `refresh=1` skips a fresh entry, but only when the entry is at least 5 seconds old; a faster refresh is
  served from memory. Refresh is still rate limited.
- **Size:** at most 500 entries per instance; expired entries are dropped first, then the oldest.
- **Nothing sensitive is cached.** Entries hold public chain data; keys and URLs are never part of a cached value or a key.
- The browser also keeps the overview for 20 seconds (TanStack Query) and shares it between Dashboard and Wallets.

**Limits of an in memory cache on serverless:** every warm function instance has its own memory, it disappears when the
instance is recycled, and concurrent instances do not see each other. The cache and the rate limiter therefore reduce
repeated calls, but guarantee nothing across instances. A shared store would be needed for that; none is used, because no
new paid infrastructure is allowed. The `TtlCache` and `RateLimiter` classes are small and self contained, so a shared
version can replace them later.

## 6. Security

- **SSRF:** the browser can never choose a URL. Provider hosts are constants; `fetchJson` refuses anything but `https`
  to an allow listed host, with no credentials and no custom port, refuses redirects, and enforces a timeout (8 s) and a
  size cap (1.5 MB). `BASE_SEPOLIA_RPC_URL` comes from the server environment, must be `https` without credentials, and is
  ignored otherwise. Unknown query parameters (`url`, `rpc`, ...) are rejected.
- **Validation:** address (strict, checksum aware), chain, `refresh`, cursor. Provider JSON is validated field by field;
  malformed rows are dropped and counted (`dropped`), never trusted.
- **Untrusted text:** token names, symbols and methods are cleaned (control, invisible and direction override characters
  removed, length capped) and rendered as text by React, never as HTML. Logos must be `https` and are loaded with no
  referrer. Explorer links are shown only if they start with `https://sepolia.basescan.org/`. A spam heuristic flags
  suspicious token names and groups them behind a toggle.
- **Errors:** safe fixed messages; only the error kind is logged on the server; a provider URL (which can contain a key) is
  never put in an error or a log.
- **Secrets:** `BASE_SEPOLIA_RPC_URL` and `BLOCKSCOUT_API_KEY` are read from `process.env` on the server only. No `VITE_`
  variable carries a secret.
- **Abuse protection:** 60 requests per minute per client IP (per warm instance), and at most 3 concurrent Blockscout calls
  per instance.
- **Headers (`vercel.json`):** `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`,
  an enforced `Content-Security-Policy: frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`,
  and a full policy in **`Content-Security-Policy-Report-Only`** mode. The full policy is report only on purpose: the
  wallet connection modal could not be tested in a browser here, and an enforced strict policy could break it. Test it
  with the modal open, then enforce it. Hashed assets are cached as immutable.
- **Never signs, never sends:** the code asks the wallet for its account and chain only, plus an optional network switch
  request. No signing or transaction call exists in `src/`.

### Dependency warnings (review, nothing changed)

`bun audit` reports 5 advisories, all transitive through the wallet libraries. None is reachable in this app and none was
changed, because the clean fixes are major version jumps inside the wallet stack.

| Package (installed) | Comes from | Why it was not changed |
|---|---|---|
| `ws` 8.21.0 (high) | `viem` > `isows` (peer `*`) | Node only; browsers use their own WebSocket and the server opens none. A `^8.23.2` override is compatible with `isows`, but it changes nothing for this app. `@walletconnect/jsonrpc-ws-connection` keeps its own 7.x copy |
| `decode-uri-component` 0.2.2 (high, moderate) | `@walletconnect/utils` pins `query-string` 7.1.3 | The patched line is a different minor series; only reachable by parsing hostile URLs inside WalletConnect, which the injected connector never does |
| `zod` (high) | `@coinbase/cdp-sdk` inside `@base-org/account` | Internal to a connector this app does not use at runtime |
| `uuid` 8.3.2 (moderate) | `@metamask/sdk` pins `^8.3.2` | The patch is v11; a forced override can break the SDK; the flagged call needs a caller supplied buffer |

Newer releases exist (wagmi 3.7, `@wagmi/connectors` 8.2, viem 2.58). Upgrading them is a separate, tested change.

## 7. Environment variables

All optional. With none set the app reads Base Sepolia through the public endpoints. Never put a secret in a `VITE_`
variable: those are shipped to every browser. Real values go in the host's environment (or a local `.env`, which is git
ignored); `.env.example` lists them without values.

| Variable | Where | Purpose |
|---|---|---|
| `BASE_SEPOLIA_RPC_URL` | server, secret | Private Base Sepolia RPC for the balance. `https` only. Default: the chain's public RPC |
| `BLOCKSCOUT_ENABLED` | server | `false` turns the indexer off (tokens and activity then report `provider_disabled`). Default `true` |
| `BLOCKSCOUT_API_KEY` | server, secret | Optional. Switches to Blockscout's central API for chain 84532. Not tested here |
| `WALLET_RATE_LIMIT_PER_MINUTE` | server | Requests per minute per client IP. Default 60, maximum 600 |
| `PROVIDER_TIMEOUT_MS` | server | Time limit for one provider call. Default 8000, maximum 20000 |
| `VITE_RPC_URL_BASE_SEPOLIA` | public | Optional RPC for the wallet connection in the browser. Not used for wallet data. No keys here |
| `VITE_API_BASE_URL` | public | Only if the API lives on another origin. Default: same origin |
| `VITE_APP_NAME` | public | Display name |

Nothing was set or changed in any production environment.

## 8. Local setup

```bash
bun install
bun run dev        # http://localhost:5173, the API runs inside the dev server (scripts/dev-api.ts), no account needed
```

`scripts/dev-api.ts` is a Vite plugin (development only) that serves the files in `api/` and loads server variables from
`.env`. In production Vercel runs the same files. Connect a wallet that is on Base Sepolia. To see data for an address
without a wallet, call the API directly, for example `curl "http://localhost:5173/api/wallet/overview?address=0x..."`.

| Command | What it does |
|---|---|
| `bun run test` | Runs the tests (Bun's test runner, no network) |
| `bun run lint` | `oxlint`, read only (it no longer fixes files; use `bun run lint:fix` for that) |
| `bun run typecheck` | TypeScript |
| `bun run check` | lint, typecheck and tests |
| `bun run check:api` | Server code imports only server safe files |
| `bun run check:i18n` | Texts are translated for the required languages (pt, es) |
| `bun run build` | Production build |

## 9. Tests

249 tests in 13 files (183 from V1, 66 added by the evolution in section 13), all with mocked providers and no network:

| Area | File |
|---|---|
| Address validation, checksum, trimming, comparison | `tests/shared/address.test.ts` |
| Raw amount parsing, decimals, exact formatting, locale, huge values | `tests/shared/units.test.ts` |
| Cache (TTL, single flight, error cache, refresh, size), rate limiter, concurrency gate | `tests/server/cache.test.ts` |
| Provider HTTP layer (SSRF refusals, status mapping, timeout, size cap, no URL in errors) | `tests/server/http.test.ts` |
| Token and transaction normalization, direction, kinds, status, malformed rows, merging, text cleaning | `tests/server/normalize.test.ts` |
| Blockscout adapter, RPC reader and error mapping, configuration | `tests/server/providers.test.ts` |
| Engine: overview, empty wallet, partial results, disabled indexer, cache behavior, pagination | `tests/server/engine.test.ts` |
| API: validation, unsupported chain, methods, rate limit, error bodies, endpoints | `tests/server/api.test.ts` |
| View state rules, partial detection, routing, activity merge | `tests/client/state.test.ts` |
| Loading, empty, error, partial, unsupported network, success, untrusted data (rendered to HTML) | `tests/client/views.test.tsx` |

Not covered by automated tests: a real browser session (wallet modal, clicks, responsive layout) and live provider
behavior. The live behavior was checked by hand against the real services while building (see section 10).

## 10. Verified end to end

With the dev server running and no mocks, the API returned for a real Base Sepolia wallet: its exact native balance from the
RPC, 15 ERC-20 tokens from Blockscout (amounts exact to the last digit), and 50 activity rows with direction, status, token
symbol and method, plus a cursor whose second page returned 50 older rows. A never used address returned an empty balance, no
tokens and no activity with HTTP 200. Invalid addresses, other chains, unknown parameters, a bad cursor and POST were
refused with 400, 400, 400, 400 and 405. A repeated request was served from the cache in about 2 ms. The rate limiter answered
429 after the 60th request in a minute.

## 11. Known limitations

- **Browser behavior was not observed.** The sandbox has no browser. The UI is covered by tests that render it to HTML and
  by type checking, not by a click through. Do a manual pass: connect, refresh, switch to another network and back, and a
  narrow screen.
- **Activity is incomplete by nature.** It lists transactions the wallet sent or received and ERC-20 transfers it is part
  of. It does **not** include internal transactions (ETH received through a contract call), NFTs, or approvals as such.
- **Token discovery is the indexer's.** Only ERC-20. The first page has up to 50 tokens; the rest is behind "Load more tokens".
  Names, symbols and logos are chosen by token creators; the spam flag is a heuristic.
- **Indexed data can lag the chain** and the public Blockscout instance may rate limit or challenge a hosting provider's IP.
- **Cache and rate limit are per serverless instance** (section 5).
- **No prices or totals, on purpose.** Base Sepolia assets have no market value.
- **One network.** The chain is fixed in `src/shared/wallet.ts` and `src/chains/registry.ts`.
- **Report only CSP**, until tested with the wallet modal.
- **Only wallets connected through the browser's injected provider** (the existing connector). No WalletConnect, no
  look up of an arbitrary address in the UI.
- Only Spanish and Portuguese are translated for the new screens (the other languages fall back to English).

## 12. Extension points

- **A new indexer or an RPC provider:** add an adapter next to `providers/blockscout.ts` that returns raw pages, a
  normalizer into the same types, and select it in `createRuntime` (`server/engine/handler.ts`). Screens and the API contract
  do not change.
- **A shared cache or rate limiter:** replace `TtlCache` and `RateLimiter` behind the same methods.
- **A second chain:** make the chain a parameter of the engine (today a constant), add a registry entry and per chain
  providers. Prices would be a new section type with a provider interface; testnets would keep showing none.
- **Looking up any address, followed wallets, alerts:** the endpoints already take an address; the UI hook takes it from
  the connected wallet today.
- **The AI assistant:** the normalized sections carry `source` and `fetchedAt`, which is what an AI context builder needs.


## 13. Evolution: Activity Intelligence, token quality, Dashboard and Wallets

This section describes what was added on top of V1. Everything in sections 1 to 12 still applies.

### 13.1 Facts and interpretations are kept apart

| Layer | Where | What it holds |
|---|---|---|
| Facts from the indexer | `ActivityItem` (`src/shared/wallet.ts`), built in `server/engine/normalize/` | hash, log index, block, block time, from, to, value, token, method name, status, decoded approve input |
| Interpretation | `src/shared/interpret.ts` (pure, no network) | one `ActivityType` per row, the `basis` it rests on, and `inferred: true` when it rests on a method name |

`interpretActivity` returns:

| Type | When | Inferred? |
|---|---|---|
| Sent / Received / Sent to self | the indexer reports a native value or an ERC-20 transfer event, and the wallet is the sender, the recipient or both | No: it follows from the addresses |
| Token approval | contract call whose decoded method name is exactly `approve` | Yes, by method name |
| Bet | contract call whose method name is exactly `bet` | Yes, by method name |
| Market creation | contract call whose method name is exactly `createMarket` | Yes, by method name |
| Contract interaction | any other contract call, with or without a decoded method | No: nothing more is claimed |
| Created a contract | the indexer marks a contract creation | No |
| Unidentified activity | not enough data (unknown kind, or a transfer the wallet is not part of) | n/a |

The names `bet` and `createMarket` come from the Acropole contract ABI (read only). Matching is exact and case sensitive
(`Bet`, `placeBet`, `createmarket` are plain contract interactions). Meridian does not read or verify the contract, so any
contract that exposes one of these names is read the same way; the row details say exactly that. A call named `transfer`
with no transfer event is a contract interaction, never a transfer.

**Approvals.** On real Base Sepolia data the same name `approve` is used by ERC-20 tokens (spender, amount) and by NFTs
(`approve(address to, uint256 tokenId)`). So the row is labelled only "Token approval". Its details show the spender and
either the amount in raw units ("Unlimited (maximum value)" when it equals the maximum uint256) or the token id, depending
on the decoded parameter name. Nothing is read when the input was not decoded as `approve(address,uint256)`.

### 13.2 Status

Shown exactly as the indexer reports it: Completed (`ok`), Failed (`error`), Pending (no status and no block), Status
unknown (hidden in the row). There is no "Rejected" anywhere: a transaction that is absent from the history, or that failed,
is not called rejected, because the indexer has no evidence of a wallet rejection. A failed transaction shows the
indexer's own reason (`result`) in the details when it is more than the placeholder `awaiting_internal_transactions`
(seen on real failed transactions).

A token transfer row has no status of its own in the indexer. If its transaction row is on the same page, it takes that
status (`statusBasis: "indexer"`). Otherwise it is shown as Completed with `statusBasis: "event"`, and the details say that
this is deduced because transfer events are only recorded for transactions that succeeded.

### 13.3 Rows, events and transactions

One transaction can produce several rows. A plain call to a token contract (the transaction goes to the token that emitted
the transfer, no ETH) appears once, as the transfer. Any other transaction that also moves tokens (a bet, a swap) keeps its
own row next to its transfer rows. Rows are unique by `hash` (and `hash:logIndex` for transfers), never by value, time or
address. The list says "Loaded: N events from M transactions", and a row that shares its hash with others says "One of N
events in the same transaction". Balances are never derived from the history.

### 13.4 Search, filters and pagination

On the Wallets page the activity card has a search box and three filters (type, status, asset), offering only values that
exist in the loaded rows. Search needs no exact match: every word must appear in the type name (in the current language,
accents ignored), the hash, an address, the method, the token symbol or the token contract. Filters and search apply to
the rows already loaded; the order is the order returned by the indexer (newest first, merged from its two lists). "Load
older activity" keeps using the API cursor, and extra pages are merged by id (no duplicates, no loss). With filters on and
no match, the card says so, offers "Clear search and filters", and, when more history exists, says only loaded activity is
searched. The Dashboard shows the latest five rows without filters.

The card says the history is read from an indexer and is not the full history of the wallet. The indexer reports one
timestamp per row (the block time). It does not report an indexing time, so only the block time is shown.

### 13.5 Tokens

Each token shows its name (or "Unknown token"), symbol (or the abbreviated contract), the exact formatted balance (cut,
never rounded up, with the full value in the tooltip, or raw units when decimals are unknown), the abbreviated contract, a
copy button and the explorer link. The card states that name and symbol are set by the token's creator, are not verified,
and that a token called USDC is not necessarily the official USDC. No price, value, market cap or total is shown anywhere.

### 13.6 Freshness and failures

- The server cache keeps the **last good reading**. If an update fails, the section is returned with that reading and a
  `stale` field (the error), and `fetchedAt` stays the time of the good reading. A reading older than 10 minutes is no longer
  served as stale. The screens say "Showing the last successful reading of ... The latest update failed, so it may be out
  of date".
- If the browser's own update fails, the previous data stays on screen with "The data could not be updated, so what you see
  may be out of date." A failed Refresh also shows its reason.
- Refresh and "load more" cannot run at the same time, show a busy state, and keep the data on screen while loading.
- All progress and extra pages are tied to the wallet and network they were loaded for (`ownerKey`). Switching wallet or
  network never shows the previous wallet's rows, and an answer that arrives late for a previous wallet is dropped.
- The Dashboard and the Wallets page read the same query, so balance, token count and activity cannot differ.

### 13.7 Navigation

The Dashboard links to `/wallets` (details) and `/wallets#activity` (history). The router keeps the anchor and scrolls to it.
Modules that are not built are listed once, plainly, as "Not available yet".

### 13.8 Verified against real data

On Base Sepolia (read only calls) the live API returned, for a busy wallet, 100 rows classified as transfers sent and
received, contract interactions and 18 approvals (NFT style, with the token id and spender decoded), all Completed. A real
`approve` and real failed transactions (status `error`, result `awaiting_internal_transactions`) were inspected before the
rules were written. No `bet` or `createMarket` transactions exist on Base Sepolia for the wallets checked, so those two
types are covered by fixtures only.

### 13.9 Limitations that remain

- `bet` and `createMarket` are recognized by method name only, and only when the indexer decoded the method (the contract
  must be verified on the explorer for the name to be known). Unverified contracts show a hex selector, which is a plain
  contract interaction.
- Search, filters and the asset list only see loaded rows. The server does not filter.
- Internal transactions, NFTs and approvals of NFT collections as such are still not listed separately.
- The interface was not exercised in a real browser in this environment (no browser available). It is covered by
  rendering tests and by checks against the live API.

### 13.10 Tests added (66)

Interpretation rules and labels; approvals (amount, maximum, token id, malformed); status and failure reasons; absence of
"rejected" in every label and translation; filters and search (partial, accents, Portuguese, combined, whitespace, clear,
order preserved); options and counts; paging without loss or duplication; token and wallet ownership of extra pages and late
answers; stale-on-failure in the cache and the engine; merge of a bet with its transfer; rendering of the activity card
(types, statuses, network, links, details, empty and no-match states, dashboard mode), of tokens (fallbacks, exact large
values, decimals, copy and explorer actions, no prices) and of data notices; router anchors.
