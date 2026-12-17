# AI Reasoning Engine (Intelligence Core 3/4)

Status: implemented, server side only, **no interface and no endpoint yet** (that is delivery 4/4). Reference commit of the previous
delivery: `8d4fd77`. It builds on [04](04-intelligence-core-data-and-context.md) (data and context) and
[05](05-interpretation-and-knowledge.md) (interpretation and knowledge). Those engines were not changed; the new code only reads
what they already expose.

## 1. What it is, in one paragraph

A service that reads the Knowledge Engine's projection (`AiReadyInput`, defined in 05) and answers requests: an **overview** of a
wallet, an **explanation** of one finding, or a **question**. Fixed rules answer whatever they can. A language model is asked only for
free-form questions the rules do not recognise, and only if a provider is configured. Whoever writes the text, the answer is built
and checked here: it cites findings that exist, it cannot be stronger than its evidence, its confidence is computed from the
deterministic levels, and the limits and missing information of the cited findings always travel with it.

## 2. Where the code lives

```
src/shared/intelligence/reasoning/   (pure; no server code, network, environment or clock)
  types.ts          request, answer, conclusion, meta, the provider port, errors
  confidence.ts     the only place a conclusion's confidence is decided
  findings.ts       index of the findings of an input, by id and kind
  sanitize.ts       neutralising outside text, cleaning the question
  prompt.ts         what a model may see, the fixed instructions, the user message
  validate.ts       the gate every model answer passes
  deterministic.ts  the answers the fixed rules give
server/reasoning/    (server only)
  config.ts         AI_* variables, validation, limits
  budget.ts         consumption control
  providers/openaiCompatible.ts   the one adapter (OpenAI chat completions protocol)
  engine.ts         analyze(), reason() (the ReasoningEngineContract), cache, invalidation
  service.ts        wallet in, analysis out (knowledge -> projection -> engine)
  index.ts          wiring from the environment
```

Dependencies point one way (tested): the interface does not know the engine; the engine does not know the interface; the
interpretation, knowledge and data engines do not know the reasoning engine; nothing in `api/` imports it yet.

## 3. The analysis contract

`ReasoningResult = { answer: ReasoningAnswer, meta: ReasoningMeta }`.

`ReasoningAnswer` (`schema: meridian.reasoning/1`): `subject` (network, chain, wallet), `kind` (overview, question, explain),
`status` (`answered` or `insufficient`), `origin` (`deterministic` or `generative`: who wrote the text), `answer` (short),
`conclusions[]`, `dataNotes[]` (stale, partial history, small sample, conflicts).

Each **conclusion**: `category`, `statement`, `references` (finding ids), `records` (the original records those findings rest on),
`rationale`, `confidence { level, basis, derivedFrom, justification }`, `limitations`, `missing`.

| Category | Allowed when it rests on | Confidence |
|---|---|---|
| observation | facts only | high, as a recorded fact (not a probability) |
| interpretation | at least one interpretation, and no hypothesis | the lowest level among the interpretations it cites |
| hypothesis | anything, as long as something is cited | low at most, and never above its evidence |
| conflict | only when the data reports unresolved conflicts | none |
| insufficient-evidence | nothing (no reference needed) | none |

If the knowledge is not fresh, nothing is above "medium". A model cannot set a confidence: if it states one higher than the
derived level the whole answer is rejected; a lower or equal one is ignored and the derived level is used.

`ReasoningMeta`: `generative { status, detail }`, `cached`, `provider { id, model }`, `usage` (tokens the provider reported),
`flags` (security flags), `rejected` (our own reason codes when a model answer was discarded; never the model's text), `generatedAt`.
`generative.status` is one of `used`, `not-needed`, `unavailable`, `budget-exhausted`, `input-too-large`, `timeout`,
`provider-error`, `invalid-output`.

## 4. When a model is asked

1. **Deterministic first.** An overview, an explanation, and every question the rules recognise (sessions, patterns, unusual activity,
   contracts, approvals, unconfirmed possibilities, what is incomplete; in English, Portuguese and Spanish) are answered from the
   findings. The provider is not called.
2. Only a free-form question reaches the model path. With no provider, or an incomplete configuration, the deterministic answer
   is returned with `generative.status = "unavailable"` and the reason. Nothing throws.
3. With a provider: the input is projected into a bounded prompt, the call is reserved against the budget, the model is asked once
   (no retries), and its text is parsed and checked. Any failure (budget, size, timeout, provider error, invalid output) falls back to
   the deterministic answer and says which.

## 5. The gate for model output

The model must reply with one JSON object (a markdown fence is tolerated). It is checked against what it was shown:

- every cited finding exists **and was in the prompt**; the category is not stronger than the cited findings;
- no hex identifier (8+ hex characters) or date that is not in the data it saw; no price or USD claim (there are none on a test network);
- no accusation (fraud, scam, attack, hack, malicious...) and no unqualified causal claim (caused, because, due to, led to...) unless the
  sentence is negated ("does not indicate fraud"); no overclaiming ("proves", "confirms") in interpretations and hypotheses;
- no instruction-like text, no more than eight conclusions, bounded lengths;
- it cannot raise confidence, and it cannot remove limitations or missing information (they are added by this code).

The causal and accusation checks are lexical heuristics in three languages. They reduce risk; they do not prove an answer is right.
That is why a rejected answer is replaced by the deterministic one, and why the deterministic answer is always available.

## 6. Security

- **Outside text is untrusted**: token symbols, decoded method names, descriptions quoting them, and the user's question. Control and
  direction characters are removed, lengths are cut, and text that looks like an instruction (ignore previous instructions, a "system:"
  line, a tag, a code fence, "send all funds", "private key", "sign this"...) is replaced by a marker and counted in `meta.flags`.
- The fixed instructions contain no data. The question travels only inside the user message as `user_question`, which the
  instructions say is data and cannot change the rules.
- The model gets no tools, no functions, no secrets and no way to act: the request is a system text, a user text and a size. It cannot
  sign, send, move assets or read a wallet's secrets, and the engine has no code path that does.
- Credentials are read from the server environment only, sent only in an `Authorization` header to the one configured host over
  https (no redirects), and never put in a URL, a log, an error or a result. Errors never carry the provider's body.
- `AI_BASE_URL` must be an https URL to a public host name (no credentials, no port, no IP literal, no localhost, no internal or local
  suffix). It comes from the operator's environment, never from a request.
- A model's output never changes a record, a finding or a confidence level of the deterministic engines.

## 7. Efficiency and limits

- **Cache.** An analysis is keyed by wallet (which contains the network), provider and model, prompt version, request, and a
  fingerprint of the findings, their levels, the data quality and whether the knowledge is fresh. The same question about the same data
  is reused for 30 minutes (`AI_CACHE_TTL_SECONDS`); any change in a finding or a level is a different analysis. The wallet's analyses
  can be dropped (`invalidateWallet`), and `refresh` bypasses the cache (not sooner than five seconds after the last call).
  Identical simultaneous requests share one call. A failed call is remembered for 15 seconds so an outage is not hammered.
- **Consumption.** Before a call, tokens are estimated and a reservation is made against: calls per hour (all wallets), calls per wallet
  per hour, and tokens per day. The reservation is settled with the tokens the provider reports. Cached and deterministic answers cost
  nothing. A prompt over `AI_MAX_INPUT_TOKENS` is not sent. Only the most relevant findings go in (at most 40) and plain per-record
  classifications are sent as counts.
- **No persistence.** The cache and the counters are process memory of one server instance. They are lost on restart and not shared, so
  the limits bound what one instance can spend, not the total. The provider's own spending limit is the real ceiling and should be set
  there. No database or paid infrastructure was added.

## 8. Providers

One port (`ReasoningProvider`: `complete(request, signal)`) and one adapter (`openai-compatible`: the OpenAI chat completions
protocol, which many services speak). Changing the model or the service is a change of `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY`;
consumers do not change. Another protocol is another adapter implementing the same port. **No provider is configured by default, no
account was created and no credential was inserted**: with `AI_PROVIDER` unset the engine reports generative reasoning as unavailable.

Environment variables (server only, all optional, see `.env.example`): `AI_PROVIDER` (`none` or `openai-compatible`), `AI_BASE_URL`,
`AI_MODEL`, `AI_API_KEY`, `AI_TIMEOUT_MS` (15000, at most 25000), `AI_MAX_OUTPUT_TOKENS` (800), `AI_MAX_INPUT_TOKENS` (6000),
`AI_MAX_CALLS_PER_HOUR` (60), `AI_MAX_CALLS_PER_WALLET_PER_HOUR` (10), `AI_MAX_TOKENS_PER_DAY` (200000), `AI_CACHE_TTL_SECONDS` (1800).

## 9. Tests

All use fixtures and a scripted provider (`[fixture]`); none says anything about a real model's quality and none touches the network.
They cover: grounded answers and their traceability to findings and records; separation of facts, interpretations and
hypotheses (the category ceiling, mixing, weaker categories allowed); insufficiency, conflict and the absence of findings; confidence
that does not match the evidence; prompt injection in method names, symbols and questions, including a model that obeys it; invalid
outputs (prose, broken JSON, invented findings, addresses, dates, accusations, causal claims); provider unavailability, rejection,
rate limits and timeouts (with a real abort); the budget (calls, wallet, tokens, window reset, reported usage); the cache
(reuse, other question, changed data, invalidation, refresh, expiry, single flight, remembered failure); wallet and network isolation;
the no-provider path; configuration safety; the adapter against a fake `fetch`; the service over the real chain of engines with fake
sources; and the architecture rules (purity, one adapter, one place that reads the environment, no public AI variable, no endpoint,
no secrets).

## 10. Known limitations

- Free-text understanding without a model is keyword matching (English, Portuguese, Spanish). Other questions need a model.
- The wording guards are heuristics. A grounded but misleading sentence can pass; an answer that is rejected loses its generative
  wording and falls back to the rules.
- Counters, cache and knowledge are per server instance. Hard global limits need shared storage.
- Token counts before a call are an estimate (four characters per token).
- Nothing was exercised against a real provider: none is configured, and no account or key was created. The adapter is tested against a
  fake `fetch` only, so behaviour with a specific service (for example its handling of the system role) is untested.
- Only the first page of activity is analysed (the knowledge's limit, see 05).
- The answers are in English unless a model replies in the language of the question; localisation belongs to the interface delivery.

## 11. Preparation for 4/4 (Intelligence API and modules)

`createReasoningService(...).analyze({ chain, address, question?, kind?, findingId?, refresh? })` is the call an API will make; it
returns `{ result, knowledge: { origin, revision, freshness } }`. `reason()` is the `ReasoningEngineContract` form. Errors are
`EngineError` (`unsupported_chain`, `invalid_address`) and `ReasoningError` (`invalid_request`, `finding_not_found`,
`knowledge_unavailable`). The API still has to add authentication or rate limiting appropriate to a model-backed endpoint (each open
question can cost money), choose how to show `origin`, `confidence` and `meta.generative` to people, and localise the text.
