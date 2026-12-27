# Project memory

Acuaduto: Web3 intelligence, productivity and discovery hub (working name). Reads testnets and mainnets. All modules in the navigation have screens; the wallet analysis is built for Base Sepolia only.

## Hard rules
- Read only. No transactions, contracts, tokens or payments. No private key on the server.
- Testnet and mainnet reading are both allowed (owner's decision, 2026-12-26). `src/shared/networks.ts` says what each network gives. Base Sepolia is the only network with the analysis and the only active entry in `src/chains`.
- No paid service or provider key without the owner's approval. AI runs on the server only.
- Zero cost (owner, 2026-12-26). Token reputation uses the free keyless GoPlus API from the server, on demand, sending only network and contract. A missing report is never shown as safe.
- Do not copy settings, keys or env values from other projects.

## Layout
`src/app` shell, `src/features/*` modules, `src/services` data access, `src/data` types and storage, `src/chains` registry,
`src/ui` design system, `src/lib` helpers, `src/config` env and wallet, `src/shared` code used by browser and server, `server` + `api` backend (`server/engine` is the Data Engine), `tests`.
Details of the wallet data layer: `docs/03-wallet-intelligence-v1.md`. Intelligence Core (canonical data, provenance, Context Engine): `docs/04-intelligence-core-data-and-context.md`.

## Habits
- Texts are written in English inside `t('...')` or `T('...')` and translated for pt and es (`bun run check:i18n`).
- `bun run check` (lint, typecheck and tests), `bun run check:api`, `bun run check:i18n` and `bun run build` before every commit. `bun run lint` never writes files; `bun run lint:fix` does.
- No blockchain or provider call in a React component: component, hook, `src/services`, Acuaduto API, `server/engine`, provider adapter.
- Raw amounts are digit strings and `bigint`, never floats. No prices for testnet assets.
- Only `src/config/env.ts` reads `import.meta.env`. Server code reads `process.env`.
- Serverless code never imports from the `@/` alias (`check:api` enforces it).

## Origin
The base was prepared from a prediction market app (Acropole) that stays untouched in its own repository. What was reused
and what was dropped is in `docs/01-audit-acropole.md`.

## Intelligence Core rules
- New consumers (interpretation, knowledge, reasoning, API) read a `WalletContext` from `server/intelligence`; they never call an adapter.
- Every id contains the network. A relation exists only where a record states it. Similar transactions are never merged.
- A failed source is an error, never an empty result. Conflicts keep every value and its origin. Token identity is always unverified.
- Tests that use made up provider answers are marked `[fixture]` and must never be described as real checks.
- Interpretation and Knowledge: every output is a finding that says fact, interpretation or hypothesis. Confidence comes only from explicit criteria (`confidence.ts`); never write a level by hand. Time or similarity never link transactions on their own; a session is a hypothesis unless the records state the link. An anomaly never means fraud. The knowledge repository is process memory, not persistence. Details: `docs/05-interpretation-and-knowledge.md`.
- AI Reasoning: a model's answer is a proposal that must pass `checkProposal`; confidence is derived in `reasoning/confidence.ts`, never taken from a model. The model gets no tools and no secrets. With no `AI_*` provider the engine answers from rules. Never add a `VITE_` AI variable. Details: `docs/06-ai-reasoning-engine.md`.
- Intelligence API: reads (GET) never reach a model; only `POST /api/intelligence/ask` can, and only through `server/intelligence-api/gate.ts` (provider + `AI_GENERATIVE_ENABLED=true` + secret `AI_ACCESS_TOKEN` as Bearer). Modules read ONE shared analysis (`useIntelligence`); findings keep their ids everywhere. Knowledge is a per-instance cache, not persistence. Never turn an unreadable source into "no activity". Details: `docs/07-intelligence-api-and-integration.md`.
- Networks: `src/shared/networks.ts` is the one registry (family, native identity, validators, explorer, colour, state by capability). A network is `active`/`limited` only after `scripts/verify-networks.ts` read it for real. Addresses are validated in their own family and never converted. Accounts and cache keys always carry the network scope. Base Sepolia keeps the wallet engine and the analysis; other networks use `server/networks/` (balance, tokens, activity in native terms). Never show a failed source as zero or empty. Details: `docs/08-networks.md`.
- Interpretation: volume and timing alone (bursts, busy days) are context, never anomalies or alerts. Near-identical sequence findings are grouped in the presentation only; every finding and transaction stays reachable.
- Hosting limit: the Vercel Hobby plan allows at most 12 serverless functions per deployment, and `api/` holds exactly 12 (health, 4 wallet, 6 intelligence, 1 network). A new endpoint means merging one first; a 13th makes the deployment fail. The old placeholder `api/assistant.ts` and the unused `src/ai/` were removed for this reason (the assistant is `POST /api/intelligence/ask`).
- Network intelligence (`src/shared/networkStats.ts`, `server/networkStats/`, `src/features/networks/`, docs/09) is keyed by the network alone and never by an address; it is served by `GET /api/network/account` with `section=network|apps` (the 12-function limit leaves no room for a new file). Keep wallet and network readings apart.
- Wallets portfolio (docs/10): followed addresses live in the browser only, each address and network keeps its last good reading, a failed refresh never zeroes a balance; connect and look-up are equal ways in; keep network data and portfolio data apart.
