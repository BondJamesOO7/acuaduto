# Intelligence Core 1/4: Data Intelligence Layer and Context Engine

This document describes what was found in the real code, what was added, and where the next three requests plug in. It is
the source of truth for the two new layers. Everything here was checked against the code and against the real Base Sepolia
sources; fixtures are named as such.

## 1. Audit of the real code (before any change)

Method: a read of every module under `src`, `server`, `api`, `scripts`, an import graph computed from the sources (71 files),
a check of the live API on real wallets, and the existing tests.

### 1.1 What exists and how data flows

```
browser                                   server (Vercel functions)
-------------------------------------     ---------------------------------------------------------
useWalletOverview (TanStack Query)        api/wallet/{overview,balance,tokens,transactions}.ts
  -> src/services/wallet.ts  --- HTTP --> server/engine/handler.ts   method, rate limit, validation, safe errors
                                            -> endpoints.ts -> WalletEngine (engine.ts)
                                                 TtlCache: single flight, error cache, stale-on-failure, prefix invalidation
                                                 -> RpcPort (viem)                 native balance
                                                 -> BlockscoutPort (http.ts)       tokens, transactions, token transfers
                                                 -> normalize/*.ts                 provider JSON -> validated view rows
```

| Area | Finding |
|---|---|
| Adapters | `RpcPort` and `BlockscoutPort` are small interfaces; only `server/engine` knows the hosts. `fetchJson` allowlists hosts, refuses redirects, caps time and size, never puts URLs in errors |
| Normalization | Provider rows are validated and dropped (and counted) when malformed. Amounts are digit strings, never floats |
| View model | `ActivityItem` is built for screens: it merges a transaction and its token transfer into one row, is relative to the wallet (`direction`), and loses the separate transaction record of a plain token call |
| Cache | One `TtlCache` per engine: keys `<chainId>:<address>:balance`, `:tokens:<cursor>`, `:activity:<cursor>`. Network and wallet are in every key |
| Pagination | Opaque base64url cursors wrapping the indexer's next page params, validated on the way in. Activity has two lists, so a cursor holds both |
| Failures | Typed error codes, safe messages, sections fail independently, stale reading on failure. **No retry** existed for the indexer (only viem's one retry for RPC) |
| Rate limit | Per client IP, in memory, per warm instance |
| Networks | Chain list in `src/chains/registry.ts` (Base Sepolia active, Ethereum Sepolia and Base planned). The engine, the Blockscout hosts and `SUPPORTED_CHAIN` are Base Sepolia only |
| Dependencies | Import graph: **0 cycles**, **0 violations** of "server never imports browser code". Screens never call a source |

### 1.2 Divergences and problems found

1. **Two sources of truth for the network.** `SUPPORTED_CHAIN` (`src/shared/wallet.ts`) repeats the id, name and explorer that the registry and the viem definition already have. Not changed (it is used everywhere); a test now fails if they ever disagree.
2. **The view model loses information the new layers need.** A plain token call was merged into its transfer and the transaction row disappeared; a transaction's reported value of `"0"` was indistinguishable from "not reported". Fixed without changing what screens see: see 2.3.
3. **No retry/backoff and no `Retry-After` handling** for the indexer. Added (section 4.4).
4. **No way to forget one wallet's cache.** Added `invalidate`.
5. **Dead code kept from the foundation:** `src/data/storage.ts`, `src/hooks/useNow.ts`, `src/lib/format.ts` (a second, unused `shortAddress`), `src/lib/timeFormat.ts`, `src/ui/Sheet.tsx`. Left alone on purpose (cosmetic cleanup is out of scope); listed here so nobody reuses the duplicate.
6. **Documentation out of date.** `docs/02-architecture.md` described the foundation (four layers, "none built yet", modules in a tab list). It is updated; `docs/03` was accurate.
7. **Statuses:** the indexer reports no status for a token transfer. The screens deduce "Completed" from the event; the core now keeps that as `statusBasis: "event"` and reports a conflict when it contradicts a failed transaction.

## 2. What was built

```
src/shared/intelligence/        pure domain code, no React, no DOM, no sources
  chain.ts      chain catalog derived from the registry; lookupActiveChain
  ids.ts        stable entity ids with the network inside
  types.ts      canonical model, provenance, results, context, contracts for later engines
  reconcile.ts  conflict detection that keeps every candidate
  context.ts    Context Engine: buildWalletContext
  validate.ts   runtime validation of datasets and contexts
server/intelligence/            server side orchestration
  sources.ts    source descriptors, SourceRegistry, DataSourcePort contract
  canonical.ts  normalization of engine sections into canonical records with provenance
  dataLayer.ts  Data Intelligence Layer: getWalletData, invalidateWallet
  index.ts      wiring over the existing engine; getWalletContext
server/engine/retry.ts          limited retries with backoff (new)
scripts/intelligence-probe.ts   developer tool: builds a real context for one address (read only)
```

### 2.1 Layers and limits

| Layer | Knows | Must not |
|---|---|---|
| Adapters (`server/engine/providers`, `rpc.ts`, `http.ts`) | external hosts, their JSON, their errors | leak provider shapes upward |
| Engine (`server/engine/engine.ts`) | adapters, cache, normalizers, retries | know about the core (dependency points one way) |
| **Data Intelligence Layer** (`server/intelligence`) | chains, the source registry, the canonical model | call a provider directly (a test enforces it) or keep its own cache |
| **Context Engine** (`src/shared/intelligence/context.ts`) | canonical records only | call anything, interpret, group, choose between conflicting values |
| Interface (`src/features`, `src/ui`, `src/services`) | the existing wallet endpoints | call RPC/Blockscout or use the core yet (a test enforces both) |

### 2.2 Data Intelligence Layer

`createDataLayer({ bindings, registry })` returns `getWalletData(request)`, `invalidateWallet(chain, address)`, `sources()` and
`chains()`.

- **Request:** `{ chain, address, refresh?, tokensCursor?, activityCursor?, include? }`. The chain is found by key, CAIP-2 id or chain id and must be **active and bound**; planned or unknown chains are refused (`unsupported_chain`). Address, cursors and parameters are validated before any source is called.
- **Source choice:** by capability and chain through `SourceRegistry` (`native-balance`, `token-holdings`, `account-transactions`, `token-transfers`). With the indexer turned off, those capabilities are `provider_disabled` with no call. Domain code never names a provider except as an id in provenance.
- **Result:** a `WalletDataSet` (`meridian.data/1`) with one `DataResult` per part:
  - `ok`: all that was asked is here. `empty`: the source answered and there is nothing. `partial`: something is known to be missing. `error`: the source failed (never shown as empty).
  - Every result carries `Provenance`: sources and capabilities, the chain entity, the subject (wallet), `retrievedAt` (the time of the last good reading, `null` for errors), `derivation`, `state`, `warnings`, `cached`.
  - `state` precedence: unavailable, stale, partial, unverified, complete. Token holdings that are complete and fresh are `unverified`, because names, symbols and decimals are claims by the token creators.
- **Canonical records** (`types.ts`): `CanonicalTransaction`, `CanonicalEvent` (ERC-20 transfer), `CanonicalToken`, `CanonicalBalance`, `Amount`, `Party`, `BlockRef`.
  - A **transaction and its events are separate records**, related by hash; a plain token call yields both.
  - Hashes are lower case (as the sources give them); `logIndex`, block numbers and cursors are kept exactly.
  - `Amount` is `{ raw: string, decimals: number | null, symbol, asset }`: never a number, never rounded. A reported `"0"` is `"0"`; a field the source did not give is `null`.
  - `CanonicalToken.identity` and `ContractEntity.identity` are always `"unverified"`.

### 2.3 Why the engine changed slightly

The engine now caches the two indexer lists *before* merging them (`getActivityParts`) and derives the merged screen list from
that (`getActivity`). The cache keys, TTLs, endpoint outputs and screens are unchanged (verified on real wallets: same row
counts, same approvals, same pages). The gain: screens and the core share one cached reading and one provider call, and the core
sees the transaction record that the screen merge hides. `ActivityItem` gained one additive field, `valueRaw` (the reported
native value, `"0"` included).

### 2.4 Context Engine

`buildWalletContext(dataset, { now?, enrichers?, extra? })` returns a `WalletContext` (`meridian.context/1`):

| Field | Content |
|---|---|
| `entities` | `transactions`, `events`, `tokens`, `contracts`, `balances`, keyed by stable id |
| `entitySources` | which sources observed each entity |
| `transactionEvents` | for each transaction hash, its event ids in log index order (also for transactions that are not loaded) |
| `relations` | typed edges with evidence and `resolved`: `event-in-transaction`, `event-of-token`, `transaction-targets-contract`, `wallet-initiated-transaction`, `wallet-party-to-event`, `wallet-holds-token` |
| `timeline` | one entry per transaction or event **in the order the source gave them** (newest first); never re-sorted or merged; each has a `SessionAnchor` |
| `gaps` | what is missing: `history-incomplete`, `indexer-may-lag`, `section-unavailable`, `stale-reading`, `event-transaction-not-loaded`, `token-metadata-unverified`, `token-metadata-missing`, `records-dropped`, `enricher-skipped` |
| `conflicts` | disagreements with **every candidate and its origin**, `resolution: "unresolved"` |
| `rejected` | records left out and why: `other-network`, `wallet-not-party`, `invalid-id` |
| `provenance` | the provenance of each dataset and the worst `overall` state |
| `sessions` | `{ status: "not-evaluated", sessions: [] }` |
| `extensions` | namespaced blocks added by enrichers |

Rules the engine keeps (each has tests):

- **Identity.** Ids include the network (`address:eip155:84532:0x...`). The same address on two networks is two entities, and a record of another network is rejected, not merged.
- **No heuristic association.** A relation exists only where a record states it (a hash and log index, a `to` address with a contract call, a token contract, a from/to address). Two wallets that use the same contract are not related. A record that does not involve the wallet is rejected (`wallet-not-party`), not associated by proximity.
- **No merging of similar transactions.** Only an identical id (the same hash, or hash and log index) is the same record. Thirty `createMarket` transactions in the same minute with the same value and contract stay thirty transactions in source order.
- **Conflicts are kept.** Compared fields: transaction status, time, from, to, value, block, method; event amount, decimals, from, to; token symbol, decimals, name. A value missing in one source is not a disagreement. A transfer event next to a failed transaction is a conflict (events are only recorded for successful transactions). The holdings list and a transfer event disagreeing on a token's decimals is a conflict.
- **Failures are not emptiness.** A failed dataset becomes a `section-unavailable` gap and an `unavailable` overall state.

### 2.5 Contracts for the next engines (types only)

`ContextConsumer<TOut>` (`consume(context) -> EngineOutcome<TOut>`), `EngineOutcome` (status, evidence references,
provenance), `ContextEnricher` (a namespaced addition to `extensions` that cannot change core fields; a clashing or failing
enricher is skipped and reported), `ActivitySessionDetector` (the extension point for sessions) and `SessionAnchor` (identifiers
only: position, transaction ordinal, counterparty, method name). Nothing implements them yet.

### 2.6 Runtime validation

`validateWalletDataSet` (what leaves the Data Intelligence Layer, checked inside `getWalletContext` before the Context Engine
runs) and `validateWalletContext` (for anything that receives a context as JSON): ids and their network, hashes against ids,
log indexes against ids, digit strings for amounts, decimals range, statuses, states, timeline and relation references,
evidence on every relation, unresolved conflicts with at least two candidates, token identity.

## 3. Sources, provenance, cache and failures

| Capability | Source | Notes |
|---|---|---|
| `native-balance` | Base Sepolia RPC (viem, server side, optional private URL) | a read of one account |
| `token-holdings` | Blockscout `addresses/{a}/tokens?type=ERC-20` | ERC-20 only; first page of up to 50 |
| `account-transactions` | Blockscout `addresses/{a}/transactions` | block time only; no indexing time is reported |
| `token-transfers` | Blockscout `addresses/{a}/token-transfers?type=ERC-20` | events with `logIndex` |

No other source was integrated. Alchemy, Goldsky, Moralis and others remain unapproved; `DataSourcePort` and
`SourceDescriptor` are the contract a future adapter must meet.

- **Cache.** One cache, owned by the engine. Keys `<chainId>:<address>:balance`, `:tokens:<cursor>`, `:activity:<cursor>`; TTLs 15 s, 60 s, 30 s; errors cached 10 s; a refresh is honored after 5 s; single flight; at most 500 entries. `invalidateWallet(chain, address)` removes every entry of that wallet on that chain only. Per warm serverless instance (see limitations).
- **Retries.** At most 2 tries per Blockscout call (first included): timeouts and "unavailable" wait 300 ms (growing, capped at 1.5 s); a rate limit is retried only if the source sent a `Retry-After` of at most 1.5 s, otherwise the limit is respected; blocked, malformed and disabled are never retried. The retry loop sits outside the concurrency gate. Worst case is bounded by the per call timeout (8 s default) and the 30 s function limit.
- **Stale readings.** If an update fails and a good reading is under 10 minutes old, the engine returns it marked stale (with the original time) and the layer reports `state: "stale"` with a warning.
- **Partial failures.** The two history lists fail independently; the balance, tokens and history fail independently; each is reported separately.

## 4. How it was verified

- Automated: 370 tests in 19 files, of which 121 are new. Tests that use made up provider answers are in `describe` blocks named `[fixture]`, and their helpers say they are fixtures. None calls a network.
- Real sources (read only, `scripts/intelligence-probe.ts`): contexts were built for three real Base Sepolia wallets (a busy sender, a wallet with 41 tokens and 18 NFT style approvals, and a never used address). All validated after a JSON round trip. They produced 100 timeline entries and 265 to 291 relations for the two active wallets (none for the empty one), no conflicts, no rejected records, and honest gaps (history incomplete, indexer may lag, 18 events whose transactions are not in the wallet's transaction list because others sent them, token metadata unverified). The empty wallet gave an `empty` activity with the lag gap and a complete overall state.
- Compatibility: the wallet endpoints return the same row counts, approvals and pages as before the change (checked live), and all existing tests pass unchanged.
- Static boundaries (`tests/intelligence/architecture.test.ts`): screens do not reach sources or the core; shared domain code has no React or DOM; the core does not import providers, RPC or the HTTP layer; the engine does not import the core; no import cycle; no new chain id or RPC URL in the core.

## 5. Decisions

1. **Build on the engine, do not replace it.** It already had the adapters, cache and error model, and it works in production. The layer reads through it, so there is one cache and one set of provider calls.
2. **Canonical records are separate from the screen view model.** Screens keep `ActivityItem`; the core uses transactions and events as separate records.
3. **Pure domain code lives in `src/shared`.** It is imported by the server today and could be imported by a worker or an API later; it has no I/O.
4. **Provenance is data, not logs.** Every dataset says where it came from, when, and how complete it is.
5. **Nothing is chosen between disagreeing values.** The first observation is the base of an entity, but the conflict list is the source of truth about disagreement.
6. **No sessions, no interpretation.** Anchors and an empty slot only.
7. **No endpoint and no screen** for the core in this request. `scripts/intelligence-probe.ts` is a developer tool.

## 6. Known limitations and risks

- Cache, rate limit and single flight are per warm serverless instance; a shared store would need infrastructure that is not approved.
- The data layer reads the engine's current pages: it does not walk all history. A consumer that needs more must pass the cursor.
- The indexer reports one timestamp (block time). The indexing time is unknown and is never invented.
- `toKind` is `"contract"` only when the indexer marked the call as a contract call or creation; otherwise `"unknown"` (the indexer does not say that a plain recipient is an account).
- Internal transactions, NFTs and ERC-20 approvals of NFT collections as such are not collected.
- Hashes are lower case as given; a source that returned mixed case would be normalized.
- Conflict detection can only see what the single current source offers (events versus transaction status, holdings versus events). Cross source conflicts are tested with a stand in second source.
- A wallet that appears as neither sender nor recipient in a record (for example activity seen only through internal traces) would be rejected (`wallet-not-party`); no such rows are collected today.
- The probe and the context are on demand; nothing computes them in the background.

## 7. Preparation for request 2/4 (Interpretation Engine)

- It implements `ContextConsumer<Interpretation[]>` over `WalletContext`; its output goes to `extensions.interpretation` through a `ContextEnricher` or is returned as an `EngineOutcome`.
- The existing screen-side interpretation (`src/shared/interpret.ts`, exact method names `approve`, `bet`, `createMarket`) can be moved behind the same contract: its inputs (`method`, `toKind`, `approval`, transfer direction) are all in the canonical records.
- Sessions plug into `ActivitySessionDetector` using `timeline[].anchor` (`sequence`, `transactionOrdinal`, `counterparty`, `methodName`); the context already keeps every transaction separate, in order, with its events.
- The engine can ask the layer for more pages with the cursors in the dataset (`nextCursor`) and re-build the context; `invalidateWallet` gives a clean read.
- `gaps` and `conflicts` tell it what not to claim.


## Update: engines built on this layer

The Interpretation Engine and the Knowledge Engine (delivery 2/4) read the `WalletContext` described here and write only under `extensions.interpretation`. See [05-interpretation-and-knowledge.md](05-interpretation-and-knowledge.md).
