# Acuaduto

A hub for people who live in Web3: one place to follow wallets, protocols and projects, organize what you do, get alerts
that matter and discover opportunities, with an AI assistant that explains what it sees. Base first, built to grow to more
chains.


**Live:** https://acuaduto.vercel.app

## The problem

Anyone can send a token to a wallet, and many of those carry links or promises built to trick newcomers. A beginner sees them next to real assets and cannot tell them apart. Public data is also spread over many explorers, one per network.

## What Acuaduto does

- Reads public data of 18 networks in one place, without connecting a wallet.
- Sorts tokens automatically into known, not verified and suspicious, and says why.
- Checks a token contract on demand (Base, Ethereum, Arbitrum, Polygon) with a third party reputation report.
- Installs on iPhone and Android as a web app, free and without an app store.

It is read only: it never asks for a private key and never signs a transaction. Coverage differs between networks, and a token without a warning is **not** proven safe.

## Roadmap

Possible next steps, without dates: full translation of every language, wallet analysis on mainnets, better history on more networks, DeFi positions, sync between devices, alerts with the app closed and more reputation sources.

**Status.** Acuaduto reads public data from testnets and mainnets. The connected wallet's analysis (Dashboard, Wallets, Projects, Alerts, Discover and Assistant)
is built for Base Sepolia only; the portfolio and the Networks module also read other networks. Everything is read only: nothing here signs or sends a transaction.
Prices are estimates for mainnet assets; testnet funds have no market value and are never counted.

Acuaduto reads 18 networks (Ethereum, Arbitrum, Polygon, Base, BNB Chain, Avalanche, Solana, Sui, Cardano, HyperEVM, Arc, Robinhood Chain, NEAR, TON, TRON and three test networks); what each one gives, with its source and limits, is in `docs/CHAIN_INTEGRATION_STATUS.md`.

Wallets opens on the portfolio of the public addresses you follow (connect a wallet or look up an address: both work, no extension needed), with one page per address. The Networks module shows what is happening on a whole blockchain (activity and applications, with source, period and freshness on every figure), apart from the wallet views that describe one address.

## Stack

React 18, TypeScript, Vite, Tailwind CSS, wagmi and viem (read only wallet connection with ConnectKit), TanStack Query,
Vercel serverless functions, Upstash Redis REST (optional). Package manager: Bun.

## Development

Prerequisites: [Bun](https://bun.sh) (see `.bun-version`).

```bash
bun install
cp .env.example .env     # optional: every variable has a safe default
bun run dev              # http://localhost:5173 (the API functions run inside the dev server)
```

| Command | What it does |
|---|---|
| `bun run dev` | Starts the frontend |
| `bun run build` | Production build into `dist/` |
| `bun run test` | Automated tests (mocked providers, no network) |
| `bun run lint` | Lint, read only (`bun run lint:fix` fixes files) |
| `bun run check` | Lint, typecheck and tests |
| `bun run check:api` | Makes sure the serverless functions only import server safe code |
| `bun run check:i18n` | Makes sure every text is translated for the required languages (pt, es) |

The serverless functions in `api/` are served by `bun run dev` itself (`scripts/dev-api.ts`, development only). Wallet data
comes from the Base Sepolia RPC and from Blockscout's public API; no account or key is needed.

## Environment variables

All optional, listed with their purpose in `.env.example`. Public ones start with `VITE_`: `VITE_APP_NAME`,
`VITE_RPC_URL_BASE_SEPOLIA`, `VITE_API_BASE_URL`. Server only: `BASE_SEPOLIA_RPC_URL`, `BLOCKSCOUT_ENABLED`,
`BLOCKSCOUT_API_KEY`, `BASE_ALCHEMY_API_KEY`, `ETHEREUM_ALCHEMY_API_KEY`, `BNB_ALCHEMY_API_KEY` (optional, full token lists on those networks), `WALLET_RATE_LIMIT_PER_MINUTE`, `NETWORK_RATE_LIMIT_PER_MINUTE` (default 240, for the network and portfolio reads), `TRONGRID_API_KEY` (optional, a free key that lifts the TronGrid request limit; never exposed to the browser), `PROVIDER_TIMEOUT_MS`. The optional `AI_*` variables, `AI_GENERATIVE_ENABLED`, `AI_ACCESS_TOKEN`, `INTELLIGENCE_RATE_LIMIT_PER_MINUTE` and `ASK_RATE_LIMIT_PER_MINUTE` (`AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY` and limits) configure the
server side AI reasoning engine; without them it answers from fixed rules. `UPSTASH_*` is reserved and not read yet. Never commit a `.env` file.

## Structure

```
src/app         shell and navigation
src/features    one folder per module (dashboard, wallets, projects, alerts, discover, assistant)
src/services    typed data access (frontend)
src/data        product types and browser storage
src/shared      code used by both browser and server (addresses, exact amounts, API types); src/shared/intelligence holds the canonical model and the Context Engine
src/chains      registry of networks (Base Sepolia active)
src/ui          design system pieces
src/lib         i18n, theme, time, wallet helpers
src/config      env, brand, wallet config
server, api     serverless backend (server/engine reads the sources, server/intelligence is the Data Intelligence Layer, api/wallet the endpoints)
tests           automated tests
docs            audits, architecture, wallet intelligence and the Intelligence Core design
```

How the wallet data works, the API, the providers and their verified limits: [docs/03-wallet-intelligence-v1.md](docs/03-wallet-intelligence-v1.md).
The Intelligence Core (data layer and context engine): [docs/04-intelligence-core-data-and-context.md](docs/04-intelligence-core-data-and-context.md) the interpretation and knowledge engines: [docs/05-interpretation-and-knowledge.md](docs/05-interpretation-and-knowledge.md), and the AI reasoning engine (server side, off until a provider is configured): [docs/06-ai-reasoning-engine.md](docs/06-ai-reasoning-engine.md). How the engines reach the product (API, modules, persistence, AI protection): [docs/07-intelligence-api-and-integration.md](docs/07-intelligence-api-and-integration.md). The networks that can be read, their sources and what was verified: [docs/08-networks.md](docs/08-networks.md).
More in [docs/02-architecture.md](docs/02-architecture.md). Where the code came from and what was left behind is in
[docs/01-audit-acropole.md](docs/01-audit-acropole.md).

## Rules of this project

- Testnet and mainnet reading are both allowed. The connected wallet analysis stays on Base Sepolia for now.
- Read only on every network: no transactions, no contract deployments, no own token, no payments.
- No paid service or third party key without approval.
- Secrets live in the host's environment, never in the repository.

## License

[MIT](LICENSE)
