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
 browser                                          server (Vercel functions)
 -----------------------------------------        ----------------------------------
 features/*   screens of each module              api/*.ts      thin HTTP handlers
    |                                                |
 services/*   typed data access  -- HTTP /api -->  server/*.ts  providers, cache (kv), AI proxy
    |
 data/*       types and local storage
 chains/*     registry of networks (viem)
 ai/*         assistant contract and providers (the engine itself runs on the server)
 ui/*         design system pieces
 lib/*        i18n, theme, time, wallet, small helpers
 config/*     environment, brand, wallet config
```

## Folders

| Path | Role |
|---|---|
| `src/app/` | The shell: header, module navigation, the active module. One line adds a module |
| `src/features/<module>/` | One folder per module: dashboard, wallets, projects, alerts, discover, assistant |
| `src/services/` | `api()` client plus one file per data service (none built yet) |
| `src/data/` | Product types (`types.ts`) and versioned browser storage (`storage.ts`) |
| `src/chains/` | The chain registry (Base Sepolia active, Ethereum Sepolia and Base planned) |
| `src/ai/` | `AssistantProvider` contract, a "none" provider, a remote provider that calls the server |
| `src/ui/` | `Card`, `Sheet`, `ComingSoon`, `LanguageSwitcher`, `AppLogo` |
| `src/lib/` | i18n (14 languages), theme, time formatting, wallet hook |
| `src/config/` | `env.ts` (the only reader of `import.meta.env`), `brand.ts`, `wagmi.ts` |
| `server/`, `api/` | Serverless backend: `kv.ts`, `GET /api/health`, `GET/POST /api/assistant` (answers "not configured") |
| `docs/` | This documentation |
| `scripts/` | `check.sh` (lint plus typecheck), `check-api-imports.ts`, `check-translations.ts` |

## How to add a module

1. Create `src/features/<name>/index.tsx` that exports a screen.
2. Add it to `MODULES` in `src/app/App.tsx`.
3. Put its data shapes in `src/data/types.ts` and its data access in `src/services/<name>.ts`.
4. Add any server code as `server/<name>.ts` plus a thin `api/<name>.ts`.
5. Write the texts in English inside `t('...')` and translate them for `pt` and `es` (`bun run check:i18n` checks it).

## How to add a chain

Add an entry to `CHAINS` in `src/chains/registry.ts`, set `status: 'active'`, and (if it needs one) add a
`VITE_RPC_URL_<KEY>` variable in `src/config/env.ts`. The wallet config, the connection card and every service that reads
the registry pick it up. Mainnet networks need an explicit decision first.

## The AI assistant

`src/ai/types.ts` fixes the contract (messages, the context the assistant may see, sources). The browser asks
`GET /api/assistant` whether an engine is configured. `POST /api/assistant` is where an engine will be connected, with its
key read from `process.env`. Rules for any engine: runs on the server, receives only what the user chose to share, explains
and suggests but never signs or sends, and cites the source of chain or market data.

## Environment variables

See `.env.example`. Public (`VITE_`): `VITE_APP_NAME`, `VITE_RPC_URL_BASE_SEPOLIA`, `VITE_API_BASE_URL`. Server only:
`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or the `KV_REST_API_*` pair), `AI_PROVIDER`, `AI_API_KEY`.
Networks, contracts, provider keys and AI keys are separate variables, and none of them has a default that points at a
production service.

## Deploy

Vercel, framework Vite, build `bun run build`, output `dist`, functions in `api/`. There is no cron. Create a new Vercel
project for this repository. Do not reuse the settings or environment variables of any other project.
