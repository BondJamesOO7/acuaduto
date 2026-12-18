# Intelligence API and product integration (Intelligence Core 4/4)

Starting point: commit `17b665d`. This delivery connects the four engines (data, context, interpretation and knowledge,
reasoning) to the product. No engine was rebuilt. Small, additive changes were made to earlier code (listed in section 9).

## 1. The API

Six functions in `api/intelligence/`, all behind `server/intelligence-api/` (one facade, one handler, one parser). Reads are
`GET`, asking is `POST`. **A read never reaches a model.** Only `ask` can, and only through the gate (section 6).

| Endpoint | Method | What it answers | Reaches a model |
|---|---|---|---|
| `/api/intelligence/overview?address&chain&refresh` | GET | The consolidated view: counts, activity summary, findings (not per-record classifications), one reading per record, contracts, alerts, discoveries | never |
| `/api/intelligence/findings?address&chain&category&epistemic&type&cursor&limit` | GET | A page of findings, stable order, cursor tied to the analysis revision, `limit` 1..50 (default 25) | never |
| `/api/intelligence/finding?address&chain&id` | GET | One finding with criteria, evidence, record snapshots with explorer links, related findings | never |
| `/api/intelligence/knowledge?address&chain&query&limit&activityType` | GET | `query` is one of contracts, activities, sessions, patterns, anomalies, hypotheses, supported, incomplete, alerts, discoveries | never |
| `/api/intelligence/ask` | POST JSON | A question, an overview or an explanation. Fixed rules first; a model only if the gate allows it and the rules cannot answer | only through the gate |
| `/api/intelligence/status` | GET | Sources, limits, how knowledge is held, what is available to THIS request | never |

**Envelope.** Success: `{ data, meta }`. `meta` carries `subject` (chain, CAIP-2, network, wallet id, address), `origin`
(`computed` this request or `stored`), `analyzedAt`, `contentUpdatedAt`, `revision`, `freshness`, `coverage` (`activities`,
`maxActivities: 100`, `historyComplete`, `sample`, `dataState`, `note`), `limitations`, `partial` and `storage`
(`cached`, not durable, not shared). Error: `{ error: { code, message } }` with fixed safe messages: 400 `invalid_address`
`unsupported_chain` `invalid_parameter`, 404 `not_found`, 405, 409 `stale_cursor`, 413, 415, 429 (with `Retry-After`), 502
`sources_unavailable` `knowledge_unavailable`, 500 `internal_error`. Errors never carry a URL, a stack, a provider message or a
prompt.

**Coverage.** The knowledge covers at most **100 records**: the first page of transactions (up to 50) and the first page of token
transfers (up to 50). It is not the full history, and every view says so (`coverage`, and the interface's coverage note).

**Validation.** Unknown or repeated parameters are refused. Only `address` and `chain` (Base Sepolia, by key or id) name what is
read; nothing from a client can set a URL, a key, a model or a limit. Post bodies must be JSON, at most 6000 characters, with
only the known fields; a question is at most 500 characters after cleaning.

**Partial states.** If the activity cannot be read and older knowledge is held, the older analysis is returned with
`partial: [{ section: "activity", code: "refresh-failed" }]` (200). If nothing is held, the answer is 502
`sources_unavailable`. An unreadable source is **never** stored as "no activity": the knowledge service refuses to ingest it
(`degraded: "activity-unavailable"`). A failed balance or token list does not stop the analysis, which is built from activity.

**No redundant reads.** One facade `load` per wallet: while the analysis is fresh no source is read, whatever the view; requests
for the same wallet that arrive together share one computation. The interface asks for one overview and every module reads it.

## 2. What each module does

- **Dashboard**: "What stands out": up to three findings (alerts first, then sessions that are interpretations, then patterns),
  the coverage note, and links to Alerts, Discover and Wallets with counts only when above zero. Nothing repeats the balance,
  tokens or activity above it; with nothing to say it says why (a small sample is named as the reason).
- **Wallets**: every activity row shows the kind of its reading (fact or interpretation), its level, "Why?" and the possible
  sessions it belongs to. A new section lists possible sessions, patterns and other findings. Opening a finding (`?finding=id`)
  shows its criteria, the transactions it rests on (each still its own record, with explorer link and "show in the activity"),
  how they were linked, what it does not show and what is missing. Balance, tokens, filters, pagination and links are unchanged.
  `?q=` pre-fills the activity search (used by Projects and the evidence links).
- **Projects**: contracts found in the wallet's own activity, always "Unknown contract" by address. Calls, failures, first and
  latest call, methods as reported, pattern findings and sessions. Change over time is shown only with at least five calls on at
  least three UTC days; otherwise the reason is shown. No names, no protocols, no links by similarity or closeness in time.
- **Alerts**: one alert per finding of unusual activity (burst, outsized value, failure cluster), change in behavior or change in
  frequency. Each says what was observed, why it matters, its confidence, limits and evidence. They never say fraud, attack or
  malice. No alerts are made from a sample too small to compare. A new type of interaction is **not** detected by any engine, so no
  such alert exists.
- **Discover**: patterns, relations the records show (approval then call to the same contract), possible sequences and changes,
  restated from the findings with their rule. Order: most recent activity, then number of records. It says the order is not
  confidence. No rankings or recommendations. Duplicates (same type on the same records) are one discovery.
- **Assistant**: questions in English, Portuguese or Spanish; the answer's wording follows the question's language. Rules answer
  sessions, patterns, unusual activity, contracts, approvals, possibilities, what is missing and what happened recently; a
  follow-up ("why?") explains the finding being discussed. Each conclusion shows its kind, confidence, links to the evidence,
  limits and what is missing. Pending, failed (with "ask again") and answered messages are distinct. "New conversation" and
  switching wallet start empty and drop any answer still on its way.

## 3. Shared identity and consistency

Every module reads the same overview (one query key per wallet) and the same finding ids. Alerts and discoveries are not new
analyses: `alert:<finding id>` and `discovery:<finding id>` point at the finding, whose content, level, evidence and limits are
those of the finding wherever it is opened. Tests check that overview, page and detail return identical findings.

## 4. Updates and invalidation

Reading uses the server's analysis while fresh; "Refresh" is an explicit action that reads the sources again (through the
existing wallet cache and its minimum interval) and replaces what is shown. The interface says when the analysis was made and that
it is not live. When the conclusions change, only that wallet's reasoning analyses are dropped. A late answer for a wallet you left
lands under that wallet's own key (analysis) or is discarded (conversation).

## 5. Persistence: assessment and decision

What exists: a process-memory cache on each serverless instance (wallet engine cache, rate limiters, the knowledge repository, the
reasoning cache and budget). Effects:
- A restart or a cold start loses it. The next request recomputes (more source reads, new revision numbers, "first analysis" again).
- Several instances answer for the same wallet independently: revisions, "new" versus "known" alerts and resolved alerts can differ
  between two requests. The alert history lasts only while an instance holds the knowledge.
- Counters (rate limits, AI budget) bound one instance, not the total.
- Conversations are in the browser page only. Nothing is saved; reloading loses them.

Decision: **no persistence was implemented.** The only candidate (Upstash, variables reserved) has no account or credentials in this
project and adding one is a new service, which was not authorised. Nothing in-memory is presented as shared or durable: `meta.storage`
and `status` say `cached`, not durable, not shared. Prepared for replacement: knowledge already sits behind a repository interface
(`KnowledgeRepository`). Three kinds of data are kept apart: derived data (alerts, discoveries, views, recomputed on each response),
cache (analysis and reasoning caches, expendable) and durable history (none today; alert history would be its first user).

## 6. AI protection

There is no sign-in. Paid generation is therefore **off by default** and needs all of: a configured provider, `AI_GENERATIVE_ENABLED=true`
and a secret `AI_ACCESS_TOKEN` (32+ characters) sent as `Authorization: Bearer`. The check happens on the server, per request, in
constant time. The secret cannot be in the browser, so the public site can never enable it. Without it a second engine with no provider
answers: fixed rules still work and the answer says generation is unavailable. Asking has its own rate limit (default 12/min per client),
the question is bounded, and the existing per-instance AI budget still applies. `status` shows only `available` and a reason.
It is not an answer to abuse by someone who holds the secret, nor a global limit: set a spending limit at the provider.

## 7. Tests

`tests/api` (derivations, every endpoint with fixtures, validation matrix, methods, limits, gate matrix, single flight, wallet
isolation, partial states, safe errors, "reads never call the provider"), `tests/client/intelligence.test.tsx` (state derivation,
language detection, wording for every finding type in three languages, every fixed engine sentence listed and translated, cards,
coverage, each module's view, activity rows, answers in the question's language, conversation rules). All data are fixtures marked
`[fixture]`; no model and no network.

## 8. Limitations

- Knowledge covers 100 records at most; older activity is not analysed.
- No browser was available: the interface was **not visually validated**, in desktop or mobile. Rendering was checked as markup only.
- No provider was configured or exercised. Generative answers have never run against a real model.
- Per-instance memory, see section 5. "New" alerts depend on one instance's history.
- Text without numbers in engine sentences is translated; sentences with numbers (some data notes) stay in English.
- Deterministic understanding of free text is keyword matching in three languages.
- The assistant's suggestions are questions to send, not stored answers; a question rules cannot answer gets a fixed-rule overview and
  says generation is unavailable.
- Blockscout's terms of use remain unverified; Alchemy is not integrated.

## 9. Earlier code touched (additive)

`ContractKnowledge.byDay` (calls per UTC day); the knowledge service refuses to ingest an unreadable activity (`degraded`); a
`question` request may carry a `findingId` focus; the deterministic answers gained "recent" and follow-up intents and fixed
sentences for statements the screens translate; the router keeps the query string (`splitTarget` returns `search`); the API client's
error code is a string; `scripts/dev-api.ts` parses small JSON bodies; test fixture `ctxFrom` honours its `wallet` option (one earlier
test was corrected to expect two wallets, as it always intended).
