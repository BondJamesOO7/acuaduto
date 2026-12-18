# Architecture

## Principles

1. **Read only.** The product reads chains and data providers. It never asks a wallet to sign a transaction, never holds a
   key that moves funds, never deploys a contract.
2. **Base first, many chains.** Every network is an entry of `src/chains/registry.ts`. No screen or service hard codes a
   network. Only Base Sepolia (testnet) is switched on.
3. **Four layers with one direction of dependency:** `features` -> `services` -> `data` / `chains`, and `ai` beside
   `services`. `ui` is shared by features and depends on nothing of the product.
4. **Secrets stay on the server.** Anything with a `VITE_` prefix is public. Keys for providers and for AI live in `api/`
   and `server/` and are read with `process.env`.
5. **No paid service without approval.** Data providers and AI engines are added one at a time, each with a decision.

## Layers

```
 browser                                            server (Vercel functions)
 ------------------------------------------         -----------------------------------------------------
 features/*   screens of each module                api/*.ts            thin HTTP handlers
 app/*        shell, router, routes                    |
    |                                               server/engine/    handler, cache, adapters, normalizers, retries
 services/*   typed calls to /api   -- HTTP /api -->    |   RpcPort (Base Sepolia RPC), BlockscoutPort (indexer)
    |                                               server/intelligence/   Data Intelligence Layer (canonical data)
 shared/*     code used by both sides                  |
   shared/intelligence/   canonical model, ids, Context Engine, validation (pure)
 chains/*     the one registry of networks
 ai/*         assistant contract (the engine is not connected)
 ui/*  lib/*  config/*   design system, i18n/theme/wallet helpers, env and wallet config
```

Direction of dependency: screens -> services -> HTTP -> handlers -> engine -> adapters. The Data Intelligence Layer reads
**through** the engine (one cache, one set of provider calls) and the Context Engine reads only canonical records. Screens do
reach the Intelligence Core only through the Intelligence API (see [07-intelligence-api-and-integration.md](07-intelligence-api-and-integration.md)). Details of the core: [04-intelligence-core-data-and-context.md](04-intelligence-core-data-and-context.md) [05-interpretation-and-knowledge.md](05-interpretation-and-knowledge.md) and [06-ai-reasoning-engine.md](06-ai-reasoning-engine.md).
Details of the wallet endpoints: [03-wallet-intelligence-v1.md](03-wallet-intelligence-v1.md).

## Folders

| Path | Role |
|---|---|
| `src/app/` | The shell, the History API router and the route table (`/dashboard`, `/wallets`, `/projects`, `/alerts`, `/discover`, `/assistant`) |
| `src/features/<module>/` | One folder per module. `wallets` holds the activity, token and balance views and the hook behind Dashboard and Wallets |
| `src/services/` | `api()` client and `wallet.ts` (typed calls to the wallet endpoints) |
| `src/shared/` | Pure code for browser and server: addresses, exact amounts, API response types, activity interpretation and filters |
| `src/shared/intelligence/` | Canonical model, entity ids, chain catalog, Context Engine, conflict detection, runtime validation |
| `src/shared/intelligence/interpretation/` | Interpretation Engine: classification, sessions, patterns, anomalies, confidence rules |
| `src/shared/intelligence/knowledge/` | Knowledge Engine: snapshots, queries, repository port and in-memory repository, input contract for the future AI engine |
| `src/chains/` | The chain registry (Base Sepolia active; Ethereum Sepolia and Base planned) |
| `src/data/` | Foundation types and browser storage (not used by any screen yet) |
| `src/ui/`, `src/lib/`, `src/config/` | Design system, i18n and theme, env and wagmi config |
| `server/engine/` | Wallet engine: handler, validation, cache, rate limit, retries, RPC and Blockscout adapters, normalizers |
| `src/shared/intelligence/reasoning/` | AI Reasoning Engine, pure part: contracts, confidence, prompt, output gate, deterministic answers |
| `src/shared/intelligence/product/` | Contracts and pure views of the Intelligence API (overview, findings, detail, alerts, discoveries, contracts) |
| `server/intelligence-api/` | The six `api/intelligence/*` endpoints: validation, limits, the generative gate, one facade |
| `src/shared/networks.ts`, `server/networks/` | The network registry (family, identity, validators, explorer, state by capability) and the native readers for EVM, Solana, Sui and Cardano ([08-networks.md](08-networks.md)) |
| `server/reasoning/` | AI Reasoning Engine, server part: configuration, budget, the provider adapter, engine, service |
| `server/intelligence/` | Data Intelligence Layer (source registry, canonical normalization, `getWalletData`, `getWalletContext`) and the knowledge service that reads the sources only when stored knowledge is not fresh |
| `api/` | `health`, `assistant`, and `wallet/{overview,balance,tokens,transactions}` |
| `tests/` | Automated tests (no network); tests using made up provider answers are marked `[fixture]` |
| `scripts/` | `check.sh`, `check-api-imports.ts`, `check-translations.ts`, `dev-api.ts` (dev server), `intelligence-probe.ts` (developer tool) |

## How to add a module

1. Create `src/features/<name>/index.tsx` that exports a screen.
2. Add it to `ROUTES` in `src/app/routes.ts` and to the icons in `src/app/App.tsx`.
3. Put data access in `src/services/<name>.ts`; a screen never calls a source.
4. Add server code under `server/` plus a thin `api/` handler; run `bun run check:api`.
5. Write texts in English inside `t('...')` and translate them for `pt` and `es` (`bun run check:i18n`).

## How to add a chain

Add an entry to `CHAINS` in `src/chains/registry.ts` and set `status: 'active'`. The wallet connection and the chain catalog
of the Intelligence Core pick it up, but reading the chain also needs a **binding**: an engine for that chain with its own
sources, registered in `server/intelligence/index.ts` and in the source registry. Until then the chain is refused
(`unsupported_chain`). Mainnet networks need an explicit decision and a provider and cost review first.

## The AI assistant

The assistant is `POST /api/intelligence/ask` (see `docs/07-intelligence-api-and-integration.md`). The browser sends a question about the
selected wallet and network; fixed rules answer first, and a model is used only when the rules cannot answer and the server-side gate
allows it (`AI_GENERATIVE_ENABLED`, `AI_ACCESS_TOKEN` and a configured provider, all read from `process.env`; paid generation is off by
default). `GET /api/intelligence/status` tells the browser what is available. Rules for any engine: runs on the server, receives only
what the findings of the selected wallet contain, explains but never signs or sends, and cites the findings and evidence it rests on.
The conversation is kept in the browser for the session only.

## Environment variables

See `.env.example`. Public (`VITE_`): `VITE_APP_NAME`, `VITE_RPC_URL_BASE_SEPOLIA`, `VITE_API_BASE_URL`. Server only:
`BASE_SEPOLIA_RPC_URL`, `BLOCKSCOUT_ENABLED`, `BLOCKSCOUT_API_KEY`, `WALLET_RATE_LIMIT_PER_MINUTE`, `PROVIDER_TIMEOUT_MS`, and the optional `AI_*`
variables of the reasoning engine (see `.env.example`). Reserved and not read yet: `UPSTASH_REDIS_REST_*`.
Networks, contracts, provider keys and AI keys are separate variables, and none of them has a default that points at a
production service.

## Deploy

Vercel, framework Vite, build `bun run build`, output `dist`, functions in `api/` (also nested). Rewrites send every non API path to the app, and security headers are set in `vercel.json`. There is no cron. Create a new Vercel
project for this repository. Do not reuse the settings or environment variables of any other project.
