# Project memory

Meridian: Web3 intelligence, productivity and discovery hub (working name). Base first, multichain ready. Foundation only.

## Hard rules
- Read only. No transactions, contracts, tokens or payments. No private key on the server.
- Testnet only (Base Sepolia is the single active chain). Mainnet needs an explicit decision first.
- No paid service or provider key without the owner's approval. AI runs on the server only.
- Do not copy settings, keys or env values from other projects.

## Layout
`src/app` shell, `src/features/*` modules, `src/services` data access, `src/data` types and storage, `src/chains` registry,
`src/ai` assistant contract, `src/ui` design system, `src/lib` helpers, `src/config` env and wallet, `server` + `api` backend.

## Habits
- Texts are written in English inside `t('...')` or `T('...')` and translated for pt and es (`bun run check:i18n`).
- `bun run check` (lint + typecheck), `bun run check:api` and `bun run build` before every commit.
- Only `src/config/env.ts` reads `import.meta.env`. Server code reads `process.env`.
- Serverless code never imports from the `@/` alias (`check:api` enforces it).

## Origin
The base was prepared from a prediction market app (Acropole) that stays untouched in its own repository. What was reused
and what was dropped is in `docs/01-audit-acropole.md`.
