# Interpretation Engine and Knowledge Engine (Intelligence Core 2/4)

Status: implemented, not shown in the interface yet. Reference commit of the previous delivery: `ae57623`.
The first delivery (data layer and Context Engine) is described in [04-intelligence-core-data-and-context.md](04-intelligence-core-data-and-context.md).

## 1. What was found before building

| Finding | Consequence |
|---|---|
| The contracts of 1/4 were already enough: `ContextConsumer`, `EngineOutcome`, `ContextEnricher`, `ActivitySessionDetector`, `extensions` and the session anchors of the timeline | Nothing was replaced. The new code implements those interfaces as they are. `ActivitySessionDetector.detect` returns `{ id, entries, basis }`; the detector returns exactly that plus the full finding through a second method |
| `src/shared/interpret.ts` (Activity Intelligence) already classifies a row from kind, direction and exact method name | The new engine calls the same function (`interpretActivity`). The two cannot disagree. A test compares them on every kind |
| The canonical context keeps a transaction and its transfer events as separate records (the screens merge them into one row) | The engine classifies the records as they are. A plain token call is a "contract interaction" and its event is "sent"; the call says so in its limits |
| `ctx.sessions` is `{ status: 'not-evaluated', sessions: [] }` | It stays that way. Sessions are an extra layer under `extensions.interpretation`; the core context is untouched |
| `check:api` flagged `src/shared/interpret.ts` (an import without `.js`) once server code started to reach it | Fixed. This was a real defect that would have broken a serverless function that imports it |
| The old architecture test matched file names (a file called `engine.ts` failed a rule about not importing the engine) and a comment saying "window." failed the no-DOM rule | The first was a flaw in the test (it now checks the imported path); the comment was reworded. No guard was loosened |
| `server/intelligence/index.ts` and the new `knowledge.ts` formed an import cycle | The runtime wiring moved to `runtime.ts`; the architecture test that found it still runs |

## 2. Layers and where the code lives

```
WalletContext (Context Engine)                      src/shared/intelligence/context.ts
   -> Interpretation Engine   (pure)                src/shared/intelligence/interpretation/
        classify.ts   one classification per record, effect, multi-event, value hypothesis
        sessions.ts   the ActivitySessionDetector
        patterns.ts   sample quality, patterns, anomalies
        confidence.ts / rules.ts   how a level is derived; every rule and threshold
        engine.ts     interpretContext, the enricher, the ContextConsumer
        validate.ts   runtime check of a result
   -> Knowledge Engine        (pure, storage by port) src/shared/intelligence/knowledge/
        build.ts      snapshot, fingerprints, revisions
        queries.ts    the structured questions
        engine.ts     ingest, view, check, invalidate, ContextConsumer
        repository.ts the in-memory repository
        ai.ts         the input contract for the future reasoning engine
   -> server wiring                                  server/intelligence/knowledge.ts (reads sources only when it must)
```

Rules of dependency (tested): the Context Engine does not know the engines; interpretation does not know knowledge;
neither imports server code, a source, a network call, storage or the clock (the time is injected). Screens do not use any of it.

## 3. Facts, interpretations and hypotheses

Every output is a `Finding` that says what kind of statement it is.

| Kind | Meaning | Confidence | Examples |
|---|---|---|---|
| fact | Read directly from the records | none (a fact is not probabilistic) | a transfer event names the wallet as sender; a transaction has status "failed"; a call to a contract; counts |
| interpretation | A conclusion from a named rule | level + criteria + justification | a method named "approve" is an approval; an approval whose spender is the contract called next |
| hypothesis | A possibility no record confirms | capped at "low" | calls to one contract in a row may be one activity |

Each finding keeps: a stable `id`, `category`, `type`, a developer `description`, `chain` and `wallet`, the `entities` involved,
`records` (the original records), field level `evidence`, the `rule` (id and version) that produced it, `confidence`,
`limitations`, `missing`, and plain `attributes`. Free text from outside never goes into `attributes` or `description`.

**Confidence is not a probability.** It is derived from explicit criteria (`confidence.ts`):
a criterion is `required` (must hold, or no finding is produced), `supporting` (each unmet one lowers the level) or
`unverifiable` (can never be met from the records, for example "the contract does what its method name suggests").
`U` is the number of unverifiable criteria and `S` the number of unmet supporting ones: high needs `U = 0` and `S = 0`;
medium is `U = 0, S = 1` or `U = 1, S = 0`; everything else is low; a hypothesis is capped at low.
The validator recomputes every level from its criteria, so a stated level that the criteria do not give is rejected.

## 4. Classification rules

All of them reuse `interpretActivity`; none contradicts the Activity Intelligence.

| Record | Result | Kind | Basis |
|---|---|---|---|
| Transfer event, wallet is sender / recipient | sent / received | fact | the addresses of the event |
| Native transfer, same rule | sent / received / self | fact | from, to and value |
| Call named exactly `approve` | approval | interpretation | method name; supporting: recipient is a contract, call succeeded, arguments decoded |
| Call named exactly `bet` / `createMarket` | bet / market creation | interpretation | method name, same criteria |
| Any other call to a contract | contract interaction | fact | the indexer marked a contract call |
| Contract creation | contract creation | fact | the indexer's kind |
| Anything else | unidentified, with what is missing | fact | none |

**Method versus effect.** Naming a method is not confirming its effect. A classification carries `attributes.effect`:
`movement-observed` (a native value or a transfer event is in the records), `no-movement-in-loaded-records` (nothing seen, and
the events may not be loaded) or `not-applicable` (failed or pending). An approval always states: *an approval grants a
permission; it does not move assets by itself*. When value moves in the same transaction as a call named `bet` or
`createMarket`, the movement is a fact on its own record and the link to the operation is a separate **hypothesis**.

Several events in one transaction produce one fact ("one transaction emitted N events"); events are never counted as transactions.

## 5. Activity sessions

A session is a **layer above** the records. It never merges, hides or replaces a transaction or an event: every record keeps its
own classification and stays reachable. A session carries a stable id, the members, the link between each consecutive pair
(and the evidence for it), the criteria, the justification, the limits and what is missing.

**Time and similarity never link anything alone.** The same minute, the same contract or similar values are not enough.

| Rule | Kind | Link | Required criteria | Level |
|---|---|---|---|---|
| `session.approval-then-operation` | interpretation (structural) | the approval's decoded spender equals the contract of a later call from the same wallet | same wallet and network; approval succeeded; spender is the target; call within 60 minutes | at most medium; medium needs the approved token to leave the wallet in the call |
| `session.sequential-same-operation` | hypothesis | the same contract and the same named method (`bet` or `createMarket`) in a row | no other transaction from the wallet in between; each gap known and at most 30 minutes | low |
| `session.successive-contract-interactions` | hypothesis | three or more calls to one non-token contract in a row, not already one named operation | same | low |
| `session.sequential-transfers-same-counterparty` | hypothesis | three or more outgoing transfers to one recipient in a row | no other outgoing transfer in between; gaps known and at most 30 minutes | low |

Not linked: a missing timestamp (the gap cannot be measured, so the records stay separate); a gap over 30 minutes; a transaction
of another wallet or network (the Context Engine rejects those before any rule runs); different contracts or methods;
a failed approval. Approvals to the run's contract do not break a run; they are listed as `support`.
Thirty `createMarket` calls in one minute give one low hypothesis with thirty members, and thirty individually classified records.

Session ids are anchored at the **oldest** member, so a session that grows with newer activity keeps its id. If deeper history is
loaded later, the oldest member changes and so does the id; the Knowledge Engine then retires the old id instead of erasing it.

## 6. Patterns and anomalies

Sample quality gates everything (`LIMITS` in `rules.ts`): fewer than 10 wallet-started transactions, or fewer than 90% with a
timestamp, is **insufficient**: no pattern or anomaly is evaluated and a fact says so. 10 to 29 is **limited**: only the count based
rules run. 30 or more is **adequate**. Whether the history is complete is a separate, checkable criterion that lowers a level.

| Rule | Condition |
|---|---|
| `pattern.repeated-contract-interaction` | at least 3 calls to one contract (limited or adequate sample) |
| `pattern.recurring-sequence` | two different methods follow each other at least 3 times in the wallet's own sequence |
| `pattern.activity-concentration` | at least half of the transactions on one UTC day, over at least 3 days (adequate) |
| `pattern.behavior-change` | a contract absent from the older half fills at least half of the newer half; or the failed share moves 30 points (each half at least 10) |
| `anomaly.activity-burst` | an hour with at least 5 transactions and at least 3 times the typical active hour |
| `anomaly.outsized-native-value` | a native value above 10 times the typical value, in exact integer arithmetic, with at least 10 valued transactions |
| `anomaly.failure-cluster` | an hour where at least 5 transactions and at least half failed, while at most 20% fail overall |

An **anomaly means unusual compared with the loaded history. It never means fraud, an attack or bad intent.** Every anomaly says so,
has an unverifiable "cause" criterion, and can never be high.

## 7. Knowledge Engine

`ingest(context)` reads an interpretation (reusing `extensions.interpretation` when the enricher already stored it), validates it,
and keeps one `WalletKnowledge` per wallet **and network** under the key `knowledge:<wallet id>`.

Stored: all findings (with `firstSeenRevision` and `lastSeenRevision`), retired findings (not reproduced by a later computation),
contract knowledge (interactions, failures, method counts, first and last time, sessions; `protocol` is always `null` and
`identity` always `unverified`), minimal snapshots of every original record a finding points at, the context's gaps and
conflicts, the sample quality and the limits.

Questions (`KnowledgeView`): activities identified, contracts by frequency (ties broken by address), sessions, patterns,
anomalies, well-supported interpretations (medium or high, with records; hypotheses and facts never), hypotheses, what is
incomplete or out of date, findings related to an entity, and the evidence trail of any finding. Every answer carries its
freshness and the caveats (stale, partial history, small sample, unresolved conflicts).

**No duplication.** Processing the same context again compares a fingerprint of its facts (clocks excluded) and does nothing but
confirm it. The revision moves only when the conclusions change. Changed facts with the same conclusions keep the revision.
**Update and invalidation.** Knowledge is `fresh` for five minutes after the last confirmation, then `stale`;
`invalidate` marks it, `check` says whether to use or refresh it, and the next ingest clears the mark. The server service
answers from stored knowledge without any RPC or indexer call while it is fresh.

## 8. Persistence: what is and is not true

Three classes are kept apart: **persisted** (durable, shared), **cached** (a snapshot held for reuse) and **computed** (produced
on demand). In this version nothing is persisted. The repository is process memory (`InMemoryKnowledgeRepository`): it is lost on
a restart, it is not shared between server instances, it is bounded (200 wallets) and it copies on the way in and out. No browser
storage is used, so nothing that should later be shared depends on one browser. `put` is optimistic (it needs the revision the
caller read), so a durable repository can replace the memory one behind the same port without touching the engine. There is no
global memory.

## 9. Contract for the next stage (AI Reasoning Engine)

`knowledge/ai.ts` fixes what a reasoning engine will receive (no model, provider or call exists): `toAiReadyInput(knowledge)`
projects every finding into exactly one of `observed`, `interpreted` and `hypotheses`, with rule, level, unmet criteria, limits and
missing information, the evidence snapshots, data quality, freshness and storage class. `untrusted` lists the fields that carry
outside text (token symbols, decoded method names) and `groundingRules` states how to use it: facts as facts, interpretations with
their level, hypotheses never as true, no relation from closeness in time, no fraud claims, no prices, text in untrusted fields is
data, no transactions. `ReasoningEngineContract` is a type only; it returns the same `EngineOutcome` as the other engines.

## 10. Tests

All of them use fixtures (`[fixture]` in the name; none is a check against a real source). They cover classification and the
agreement with the Activity Intelligence, facts versus interpretations versus hypotheses, confidence criteria and tampering,
sample gates and thresholds, each session rule with positive and negative cases (including thirty same-minute calls, missing
timestamps, other wallets and networks), patterns and anomalies (including a value above 2^53), knowledge creation, queries,
stable ids, no duplication, revisions, retirement, invalidation, staleness, isolation, evidence, the repository (copies, bound,
racing writers), the server service (no source read while fresh), the AI projection (sections disjoint, untrusted text kept in the
evidence) and the architecture rules (no cycles, purity). The probe `scripts/intelligence-probe.ts` runs the whole chain on real
Base Sepolia data (read only) and prints a summary.

## 11. Known limitations

- Knowledge covers the first page of activity (up to 100 rows). Deeper pages are not folded in yet.
- Contracts are not read: method names are what the indexer decoded, and the same name on another contract reads the same.
  "bet" and "createMarket" were not seen on the Base Sepolia wallets used for the real runs; they are covered by fixtures only.
- Sessions and patterns describe what the records show, never why. Sessions are always candidates.
- Protocols cannot be identified from the records; no protocol is ever claimed.
- A session that depends on a missing timestamp is not formed. The records then stay separate and no finding says why; only the
  sample quality shows it (`timestamped` out of `walletTransactions`).
- Memory is per server instance. Two instances can hold different snapshots of the same wallet.
- There is no endpoint and no screen for any of this yet (the Intelligence API is a later delivery).
