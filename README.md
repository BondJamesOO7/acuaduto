# Meridian

A hub for people who live in Web3: one place to follow wallets, protocols and projects, organize what you do, get alerts
that matter and discover opportunities, with an AI assistant that explains what it sees. Base first, built to grow to more
chains.

> Meridian is a working name. It lives in `src/config/brand.ts` and `index.html`.

**Status: foundation.** This repository is a prepared base, not the product. The shell, the wallet connection, the chain
registry, the design system, the translations and the AI contract are in place. The modules show what they will do and are
marked "Not built yet". Nothing here sends transactions, and there are no contracts or tokens.

## Stack

React 18, TypeScript, Vite, Tailwind CSS, wagmi and viem (read only wallet connection with ConnectKit), TanStack Query,
Vercel serverless functions, Upstash Redis REST (optional). Package manager: Bun.

## Development

Prerequisites: [Bun](https://bun.sh) (see `.bun-version`).

```bash
bun install
cp .env.example .env     # optional: every variable has a safe default
bun run dev              # http://localhost:5173
```

| Command | What it does |
|---|---|
| `bun run dev` | Starts the frontend |
| `bun run build` | Production build into `dist/` |
| `bun run check` | Lint and typecheck |
| `bun run check:api` | Makes sure the serverless functions only import server safe code |
| `bun run check:i18n` | Makes sure every text is translated for the required languages (pt, es) |

The serverless functions in `api/` are not served by `bun run dev`. Set `VITE_API_BASE_URL` to a deployment, or run them
with your host's own dev tool.

## Environment variables

Listed with their purpose in `.env.example`. Public ones start with `VITE_`: `VITE_APP_NAME`, `VITE_RPC_URL_BASE_SEPOLIA`,
`VITE_API_BASE_URL`. Server only: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL`,
`KV_REST_API_TOKEN`), `AI_PROVIDER`, `AI_API_KEY`. Never commit a `.env` file.

## Structure

```
src/app         shell and navigation
src/features    one folder per module (dashboard, wallets, projects, alerts, discover, assistant)
src/services    typed data access (frontend)
src/data        product types and browser storage
src/chains      registry of networks (Base Sepolia active)
src/ai          assistant contract and providers
src/ui          design system pieces
src/lib         i18n, theme, time, wallet helpers
src/config      env, brand, wallet config
server, api     serverless backend
docs            audit of the source project and the architecture
```

More in [docs/02-architecture.md](docs/02-architecture.md). Where the code came from and what was left behind is in
[docs/01-audit-acropole.md](docs/01-audit-acropole.md).

## Rules of this project

- Testnet only (Base Sepolia). Mainnet needs an explicit decision and a review.
- Read only: no transactions, no contracts, no tokens, no payments.
- No paid service or third party key without approval.
- Secrets live in the host's environment, never in the repository.
