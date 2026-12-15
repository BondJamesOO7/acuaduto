# Audit of Acropole (the source project)

Read only. Acropole is a USDC prediction market app. It was inspected at commit `32681a3` of its repository and was not
modified. This file records what was found and what the new product takes from it.

Legend: **A** reuse as is, **B** reuse with changes, **C** remove or replace, **D** build from scratch.

## 1. Overview

| Area | What Acropole has |
|---|---|
| Size | about 18,000 lines of TypeScript and CSS in `src/`, `server/`, `api/`, plus 5 Solidity files and 2 large ABI files |
| Frontend | Vite 6, React 18, TypeScript 7, Tailwind 3, wagmi 2, viem, ConnectKit, TanStack Query, framer-motion, sonner |
| Backend | Vercel serverless functions in `api/` (7 routes) that call plain modules in `server/` |
| Data | No SQL database. State lives on the blockchain, in a key-value store (Upstash Redis REST) for hidden markets and saved results, and in browser storage for preferences |
| Auth | No accounts. A wallet signature proves an admin (`hide` actions). Circle passkey wallets for people without an extension |
| Web3 | Injected wallets only. Two Solidity market contracts, ABIs, event reads, transaction hooks |
| i18n | 14 languages, about 750 texts per language, a check script that fails on missing texts |
| Deploy | Vercel (`vercel.json`: Vite build, functions up to 60 s, one daily cron) |
| Tests | None for the app. Foundry tests exist for the contracts only |

## 2. Architecture

- **Pages and components.** `src/App.tsx` (827 lines) is the composition root and holds a lot of feed logic. 52 components in
  `src/components/`, several over 500 lines (`CreateSheet`, `DailyBatchSheet`, `MobileAppModal`, `MarketCard`).
- **Domain logic** is in `src/lib/` (market parsing, ladder rules, evidence, duplicates). It is tightly tied to prediction
  markets and is not useful outside them.
- **Hooks** in `src/hooks/` read markets, bets and prices with TanStack Query. `useNow` and `useTx` are generic.
- **Server** modules in `server/` (`autoResolve`, `faucet`, `hidden`, `records`, `sources`, `prices`, `zerion`, `kv`).
  Handlers in `api/` are thin wrappers, which is a good pattern to keep.
- **Generated modules** `src/onchain-facts.ts`, `onchain-money.ts`, `onchain-wait.ts` are written by the workspace
  tooling and describe Arc and Circle networks. They are not part of the new product.

## 3. Classification

### A. Reuse directly (copied)

| File | Why |
|---|---|
| `.oxlintrc.json`, `tsconfig.json` (paths trimmed), `postcss.config.js`, `tailwind.config.js`, `.bun-version` | Same toolchain |
| `scripts/check.sh`, `scripts/check-api-imports.ts` | Lint plus typecheck in one command, and a guard that stops the serverless functions from importing browser-only paths (this caught a real production crash) |
| `src/lib/timeFormat.ts` | UTC plus local time with a time zone label. Useful for every activity feed |
| `src/hooks/useNow.ts` | One shared clock |
| `src/ui/Sheet.tsx` (from `components/Sheet.tsx`) | Accessible modal sheet |
| `src/ui/LanguageSwitcher.tsx` | 14 language menu with right to left support |
| `server/kv.ts` | Small Upstash REST client that ignores empty variables |
| `src/lib/i18n.tsx`, `src/lib/theme.tsx` | Language and theme providers (storage keys renamed) |

### B. Reuse with changes (kept as a reference in the original, not copied yet)

| Original | Use in the new product | Change needed | Risk |
|---|---|---|---|
| `src/index.css` | Design tokens and the `glass` classes | Done: palette replaced, marble artwork removed, class names kept | Low |
| `server/sources.ts`, `server/prices.ts`, `api/source.ts`, `api/price-history.ts` | Price and market data providers (CoinGecko, DefiLlama) | Strip prediction rules, keep the retry, cache and two source ideas | Medium: provider limits, key handling |
| `server/zerion.ts`, `api/zerion-wallet.ts`, `src/hooks/useZerion.ts` | Wallet portfolio data | Needs a Zerion key. Not enabled: it may be a paid service | Medium: cost and terms |
| `src/lib/wallet.ts`, `src/config.ts` | Wallet connection | Done: rewritten read only, chains from a registry | Low |
| `src/hooks/useTx.ts` | Transaction state | Not needed while the product never sends transactions | None |
| `src/lib/priceSources.ts` | Average of two sources with a spread check | Reusable for any "two sources must agree" rule | Low |
| `src/components/AssetIcon.tsx`, `@web3icons/react` | Token and chain icons | Pick the icons the new product needs | Low |
| `src/lib/share.ts` | Correct share links behind a preview proxy | Keep when sharing is built | Low |
| `vercel.json` | Deploy settings | Done: cron removed, shorter function limit | Low |
| `server/records.ts` | Saving small results with a memory fallback | Pattern is reusable for caches | Low |

### C. Removed or replaced (not copied)

- **Everything prediction market:** `MarketCard`, `MarketTile`, `LadderTile`, `HorizonSlot`, `BetSheet`, `CreateSheet`,
  `DailyBatchSheet`, `MyBets`, `Transparency`, `AdminPanel`, `Roadmap`, `FeaturedRow`, `CoinSection`, `TileClaim`, and the
  rest of the 52 components; `src/lib/market*.ts`, `ladder.ts`, `evidence*.ts`, `duplicates.ts`, `feedGroups.ts`,
  `stocks.ts`, `templates.ts`, `problems.ts`, `nyTime.ts`; hooks for markets, bets and resolution.
- **Server:** `autoResolve`, `hidden`, `faucet` and their routes. The faucet and the resolver hold private keys and send
  transactions. The new product must not.
- **Contracts and tooling:** `contracts/`, `foundry.toml`, `remappings.txt`, the self deploy and fork verification scripts,
  the generated Arc modules, `lib/forge-std`.
- **Circle SDKs** (`@circle-fin/*`, 7 packages) and `@openzeppelin/contracts`: passkey wallets and bridging are not in the
  first version. They also carry most of the dependency vulnerabilities (see section 5).
- **Brand and content:** names, logos, PWA images, marble artwork, the 750 prediction market translations, the roadmap.
- **Studio specific files:** the trace and console capture files, the watermark, `AGENTS.md` and `.agents/`.

### D. Build from scratch

- The product modules: dashboard, wallet and protocol intelligence, projects, alerts, discovery.
- The AI assistant (server side proxy, context builder, provider adapters).
- The multichain data layer (indexing or provider reads per chain).
- A real database when data must follow the user across devices.
- Accounts or sign in with a wallet signature, if the product needs them.
- Tests (none exist to port).

## 4. Findings in Acropole (for the record)

1. No automated tests for the app. Quality relies on lint, typecheck and the translation check.
2. `App.tsx` and several components are very large. The new base splits by feature folder instead.
3. The faucet limits (per address and per IP) live in function memory and reset on a cold start. Fine for a testnet demo,
   not a defence.
4. Server routes that accept `POST` (`hidden`, `auto-resolve`, `faucet`) are public. They are guarded by signatures, time
   windows and checks, but have no shared rate limit.
5. The admin check trusts a wallet signature of a message that names the action, so it is replay safe for 5 minutes only.
6. `bun audit` reports 47 advisories (1 critical, 25 high, 15 moderate, 6 low). Most come through the Circle and Solana
   SDKs and WalletConnect (`ws`). The new base drops the Circle SDKs.
7. Only the injected wallet connector is configured, so mobile wallets need WalletConnect for the new product.
8. No secret was found in the tracked files. `.env` is ignored. Private keys exist only as server environment variable names.
9. Texts and rules were written for one product. The translation tables cannot be reused outside it.

## 5. Dependencies

| Package group | Decision |
|---|---|
| react, react-dom, vite, tailwind, typescript, oxlint | Keep |
| wagmi, viem, connectkit, @tanstack/react-query | Keep (viem pinned, as in the original) |
| sonner, lucide-react, clsx | Keep |
| framer-motion, @web3icons/react, tailwind-merge, vite-plugin-node-polyfills | Dropped for now, add when a screen needs them |
| @circle-fin/* (7), @openzeppelin/contracts | Dropped |

## 6. Risks of the reuse

- **Look and feel carries over.** The glass and token system is generic, but a new identity should still be designed.
- **Provider terms.** CoinGecko, DefiLlama and Zerion have limits and terms. Keys must be requested one by one.
- **Mainnet.** The first version is testnet only (Base Sepolia). Real value changes the review needed.
- **AI.** Any assistant must run on the server and see only data the user chose to share.

## 7. Result of the preparation

| Check | Acropole | New base |
|---|---|---|
| Lines of code (src, server, api) | about 18,000 | about 1,600 |
| Runtime dependencies | 20 | 9 |
| `bun audit` advisories | 47 (1 critical, 25 high) | 5 (3 high, 2 moderate), all transitive |
| Lint, typecheck, API import check, translation check, build | passing | passing |
| Serverless routes | 7 | 2 (`health`, `assistant`) |
| Contracts, keys that sign, cron jobs | yes | none |

The remaining advisories come through the wallet connection libraries (WalletConnect and its `ws` dependency) and should be
re-checked when those packages are upgraded.
