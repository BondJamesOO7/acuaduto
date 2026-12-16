# Meridian: complete project audit

Audit date: 2026-12-16. Audited commit: `f5ba4ef` on `main` (clean working tree, equal to `origin/main`).
Deployment: https://meridian-web3.vercel.app/ (Vercel status for `f5ba4ef`: success).
Scope: diagnostic only. No source, configuration, dependency or deployment was changed. This file is the only addition.

How to read the evidence tags used below:

- **[measured]** observed by running a command or an HTTP request during this audit.
- **[code]** read in the repository.
- **[docs]** taken from an official provider or Base documentation page found on 2026-12-16. Prices and limits change, so confirm
  them again on the day a decision is made.
- **[third-party]** reported by a source that is not the provider. Treat it as a lead, not a fact.
- **[unverified]** not checked in this audit (the reason is given).

What this audit could not do: there is no browser in the audit environment, so nothing was clicked. The wallet connection,
console errors, failed browser requests, visual layout and mobile layout were **not observed**. In their place the audit used
HTTP probes of the live site, a server side render of every screen, a static read of the production bundle and a review of the
source. The owner reported that the wallet connected on Base Sepolia and showed address and network, which matches the code.

---

## 1. Executive summary

**Current state.** Meridian is a deployed, healthy **foundation**: a single page shell with six module tabs, a read only wallet
connection (injected wallets only), a chain registry with one active network (Base Sepolia), theme and language switching,
an AI provider contract with no engine behind it, and two serverless routes. Everything that would make it a product, the data,
the persistence, the alerts, the discovery and the assistant, is not built. That is by design of the foundation, and it is why
the connected wallet shows an address and a network but no intelligence: **no code reads any chain or provider data**.

**What works** [measured / code]:

- Lint, type check, import boundary check, translation check (required languages) and production build all pass.
- The deployed bundle is byte identical (same content hash `index-D__LWmC5.js`) to a fresh build of the audited commit.
- `GET /api/health` and `GET /api/assistant` answer correctly. `POST /api/assistant` answers 501 as designed.
- Wallet connection state, chain detection and the theme and language switches are implemented.
- No secret is present in the repository history or in the shipped bundle. Dependency advisories fell from 47 (source project)
  to 5, all transitive.

**What is incomplete:**

- No landing page, no Command Center, no routes. Navigation is local component state (refresh and back button do not work like
  a site, links cannot be shared).
- No wallet intelligence: no balance, token, price, history or protocol data. No Data Engine.
- No persistence beyond theme and language. Followed wallets, projects, notes and alerts do not exist yet.
- The assistant has no engine and no chat interface.
- No tests at all. 12 of 14 languages are untranslated for the shell.

**Major risks, in order:**

1. **The public Base Sepolia RPC cannot power wallet intelligence** [measured]. `eth_getLogs` is capped at a 200 block range, and
   Base makes 5 blocks per second, so 200 blocks is about 40 seconds of history. Token discovery and transaction history need an
   explorer API or an indexer. Base's own documentation says the public endpoint is "not suitable for production".
2. **The wallet bundle is heavy** [measured]. The main chunk is 1.21 MB (384 KB gzip) and the build pulls in Coinbase, Base
   Account, MetaMask and WalletConnect SDKs although only the injected connector is configured.
3. **No security headers** [measured]. Only HSTS is sent. No CSP, frame protection, content type or referrer policy.
4. **Provider terms conflict with a zero cost goal.** CoinGecko's free Demo plan has no commercial rights and needs attribution,
   Moralis has no free plan, Etherscan charges for Base Sepolia, NVIDIA's free Nemotron API is for prototyping only [docs].
5. **Zero test coverage** and no continuous integration, so the checks above only run when someone remembers to run them.
6. **Navigation does not match the intended philosophy** (no independent landing page, no ENTER action, no dedicated Command
   Center, no page per module).

**Single most valuable next task:** build the **wallet overview vertical slice** (a small Data Engine plus real native balance,
token balances and recent activity for Base Sepolia, with loading, empty, error and unsupported network states). See section 9.

---

## 2. Functional inventory

Status words: **working**, **partial**, **placeholder** (an intentional "Not built yet" screen), **mock** (hard coded data shown
as real), **missing**. No mock data was found anywhere: the app shows no invented numbers.

| Area | Status | Evidence and notes |
|---|---|---|
| Landing page with ENTER action | missing | The first screen is the app shell. [code `src/app/App.tsx`] |
| Command Center (dedicated dashboard) | partial | `features/dashboard` shows a connection card (wallet, network) and a placeholder. It is the default tab, not a page. |
| Separate pages per module | missing | Six tabs swap a component. There is no router, no URL per module. [code] |
| Dashboard | partial | The connection card works. With no wallet it prints the **target** network ("Base Sepolia") under "Network", which reads like a detected network. [measured by SSR] |
| Wallets | placeholder | Lists three planned capabilities. |
| Projects | placeholder | Types exist in `data/types.ts`, no screen, no storage in use. |
| Alerts | placeholder | `AlertRule` type only. |
| Discover | placeholder | `Opportunity` type only. |
| Assistant | partial | Asks `GET /api/assistant` and shows "not configured". No input box, no messages, no provider. A network error also displays "not configured" (silent failure, see section 3). |
| Wallet connect | working | `injected()` connector via ConnectKit (reported working by the owner). No WalletConnect, so mobile wallet apps without an in page provider cannot connect. [code] |
| Wallet disconnect | working (unobserved) | Provided by the ConnectKit modal. Not clicked in this audit. |
| Network detection | partial | `useWallet().chain` maps the wallet chain id to the registry. It also matches **planned** entries (Ethereum Sepolia would show as recognized although it is not active). No "switch network" action. [code] |
| Unsupported network state | partial | Text only ("Network not supported yet"). No guidance, no switch button. |
| Language switching | working | 15 languages in the menu. Only `pt` and `es` have the shell texts; the other 12 fall back to English by design (`check:i18n` reports counts only). |
| Light and dark theme | working | Toggle persists in `localStorage`; first visit follows the system. |
| Responsive layout | partial (unobserved) | Tailwind classes are mobile first (wrapping header, scrolling tab strip). Not viewed on a device. |
| Refresh and navigation | partial | A refresh always returns to the Dashboard tab. Direct URLs other than `/` return the Vercel 404 page because no rewrite exists. [measured: `/dashboard`, `/wallets` → 404] |
| Loading, empty, error states | partial | Only the Assistant has a "Checking..." state. No empty or error states exist because no data is read. |
| `GET /api/health` | working | 200 JSON, `cache-control: no-store`. [measured] |
| `GET/POST /api/assistant` | working as designed | GET `{"available":false}`, POST 501. [measured] |
| Data services (`src/services`) | missing | Only `api.ts`, the HTTP client. |
| Persistence (`data/storage.ts`, `server/kv.ts`) | scaffold, unused | Code exists, nothing calls it. |
| Tests | missing | No test files, no runner. |

### Navigation and sitemap

The philosophy asks for an independent landing page with a clear ENTER, a dedicated Command Center, separate pages for major
modules and progressive disclosure. The current shell satisfies none of the first three. Suggested sitemap (not a redesign):

```
/                         Landing: what Meridian is, one ENTER button, language and theme
/app                      Command Center: at most five summary cards, each opens its module
/app/wallets              Followed wallets list
/app/wallets/:chain/:address   One wallet: overview, tokens, activity (progressive: summary first)
/app/protocols            Protocols you follow
/app/protocols/:id        One protocol
/app/projects             Projects
/app/projects/:id         One project: wallets, notes, links
/app/alerts               Alert rules and the inbox
/app/discover             Opportunity feed with filters
/app/assistant            Assistant (also reachable as a side panel from any page)
/app/settings             Language, theme, network, data and privacy, export and delete data
/privacy  /terms          Legal pages (needed before collecting any data)
```

Progressive disclosure rule for the Command Center: each card shows one headline number or sentence, one status and a link
("2 wallets, 1 alert needs attention"). Detail lives one click deeper. This needs a router and a rewrite rule in `vercel.json`.

---

## 3. Architecture assessment

### 3.1 Strengths [code]

- **Layering is clean and small** (about 1,700 lines in 71 files): `features` → `services` → `data` and `chains`, with `ai`, `ui`,
  `lib` and `config` beside them. No cycles, no feature imports another feature.
- **Chain registry** (`src/chains/registry.ts`): one list drives wallet config, detection and, later, services. Adding a chain
  is one entry. Mainnet is deliberately absent (no RPC, no chain id).
- **Server boundary is enforced by tooling**: `check:api` fails the build if a serverless file imports the `@/` alias.
- **AI contract exists before any engine** (`src/ai/types.ts`): messages, a bounded context, sources, `available` flag. The
  design rules (server side, no signing, cite sources) are written in the contract.
- **Environment reads are centralized** in `src/config/env.ts`.
- **Low dependency count**: 9 runtime packages.

### 3.2 Weaknesses

| # | Finding | Where | Impact |
|---|---|---|---|
| A1 | **Dead scaffolding.** Never imported: `src/ui/Sheet.tsx`, `src/hooks/useNow.ts`, `src/lib/timeFormat.ts`, `src/data/storage.ts`, `server/kv.ts`. `data/types.ts` is used only by `ai/types.ts`. | listed | Dead code looks supported but is untested. Keep only what the next tasks will use. |
| A2 | **Unused dependency** `clsx` (0 imports). | `package.json` | Cosmetic, but it should be removed when dependencies are next touched. |
| A3 | **Config drift.** `.env.example` and docs describe `AI_PROVIDER`, `AI_API_KEY`, `UPSTASH_*`; no code reads them (`api/assistant.ts` hard codes `available:false`). | `.env.example`, `api/assistant.ts` | A deployer could set variables that do nothing. |
| A4 | **A rule is broken by the code that states it.** "Only `config/env.ts` reads `import.meta.env`" but `config/brand.ts` also reads it. | `src/config/brand.ts` | Minor; fix when touching config. |
| A5 | **No router.** Module selection is `useState` in `App.tsx`. | `src/app/App.tsx` | Blocks deep links, back button, sharing, analytics, and the whole sitemap above. |
| A6 | **Planned chains are treated as recognized.** `chainById` searches every registry entry, including `status: 'planned'`. | `src/chains/registry.ts` | A wallet on a planned network would show as supported. |
| A7 | **Silent failure in the assistant status check.** Any error in `loadAssistantProvider` collapses to the "none" provider, so an outage looks like "not configured". | `src/ai/index.ts` | Misleading status. Distinguish "not configured" from "could not reach the server". |
| A8 | **Heavy wallet layer.** `import { injected } from 'wagmi/connectors'` resolves to the full connectors package; the build warns about Coinbase, Base Account and Porto SDKs and ships WalletConnect modal chunks (84 files in `dist/assets`). The 1.21 MB main chunk loads on every visit. | `src/config/wagmi.ts`, ConnectKit | Slow first load on mobile; larger attack and advisory surface. |
| A9 | **Global mutable language** (`currentLang` in `lib/i18n.tsx`) read by `tr()` outside React. | `src/lib/i18n.tsx` | Fine today; becomes a trap with server rendering or tests. |
| A10 | **Assets are revalidated on every visit.** Hashed files are served with `cache-control: public, max-age=0, must-revalidate`. [measured] | `vercel.json` (no `headers`) | Extra round trip per file; should be `immutable`. |
| A11 | **Fonts come from Google Fonts at runtime.** [code `index.html`] | `index.html` | Third party request, privacy and CSP complexity. |
| A12 | **`LanguageSwitcher` is the largest component** (190 lines, mostly inline SVG flags). | `src/ui/LanguageSwitcher.tsx` | Acceptable, but flags could be data. |

No duplicated business logic was found (the code base is too small for it). No tight coupling beyond A5.

### 3.3 AI layer assessment

- **Provider independence: yes at the interface level.** `AssistantProvider` has no vendor type. `remote.ts` calls one server
  route; the engine choice would live in `api/assistant.ts`.
- **Server side execution: yes by design**, nothing in the browser can hold a key. The server route has no engine yet.
- **Never executes financial operations: enforced only by convention.** The contract has no tool or action concept, and the app
  imports no write hook today, but nothing in the tooling prevents someone adding `useWriteContract`. Add a lint or import
  rule that bans wagmi write and signing hooks (see S9).
- **Future providers (NVIDIA Nemotron and others):** design the server adapter around the OpenAI compatible Chat Completions
  format. NVIDIA's hosted catalog and OpenRouter-style partners both expose it [docs, third-party], so one adapter with a
  configurable base URL and model covers Nemotron, partner hosts and a self hosted NIM container without touching the client.
- **Missing pieces:** the **AI Context Engine** (build a bounded, provenance tagged context from normalized data, redact, budget
  tokens), request schema validation, streaming, per user quotas, an evaluation set. All of them depend on a Data Engine that
  does not exist yet.

---

## 4. Wallet and Data Engine assessment

### 4.1 What exists today

The connection card reads address and chain id from the wallet (`useAccount`). **No component calls an RPC method, a provider or
a Meridian API for wallet data.** The wagmi transport for Base Sepolia is `http(undefined)`, so it falls back to the chain
definition's public endpoint `https://sepolia.base.org` [measured: `viem/chains` baseSepolia]. `VITE_RPC_URL_BASE_SEPOLIA` can
override it, but a `VITE_` variable is public (see S2).

### 4.2 Capability matrix

| Capability | Status in code | Can plain RPC do it? | What it really needs |
|---|---|---|---|
| Connected address and network | implemented | n/a (wallet provider) | Add WalletConnect for mobile wallets later |
| Chain registry and RPC config | implemented (3 entries, 1 active) | n/a | Keyed RPC behind a server proxy, see S2 |
| Native ETH balance | **nonexistent** | **Yes.** `eth_getBalance` answered in 115 ms [measured] | Nothing else |
| ERC-20 balance of a **known** token | nonexistent | **Yes.** `balanceOf` per token; viem's Base Sepolia definition includes Multicall3 (`0xca11…ca11`) so N tokens cost one call [measured] | A token list (static or from an API) |
| **Token discovery** (which tokens a wallet holds) | nonexistent | **No.** RPC has no "tokens of an address" method | Indexer or explorer API |
| Token metadata (name, symbol, decimals) | nonexistent | **Yes** for a known contract (three `eth_call`s) | Logos and descriptions need an API |
| Token prices | nonexistent | **No** | A price API. **Base Sepolia tokens have no market value**, so prices only apply on mainnet |
| Transaction history | nonexistent | **No.** There is no address to transactions index. Scanning logs is not viable: the public endpoint rejects `eth_getLogs` over a **200 block** range (`-32614`) and 200 blocks is about 40 seconds at 5 blocks per second [measured]. Native ETH transfers do not produce logs at all | Explorer API or indexer |
| ERC-20 transfer history | nonexistent | Only for the last ~40 seconds | Explorer API or indexer |
| Contract and protocol activity | nonexistent | Per contract, via `eth_getLogs`, same 200 block limit on the public endpoint; keyed providers allow larger ranges but Base advises under 2,000 [docs] | Indexer (subgraph or stream) for history |
| Protocol facts (TVL, category) | nonexistent | No | DefiLlama (mainnet data only) or curated data |
| Error handling and silent failures | partial | n/a | `api()` has a typed error; the assistant check hides errors (A7); no data errors exist yet |

### 4.3 Target architecture

```
 wallet address (connected, or typed in by the user, always read only)
          |
          v
 DATA ENGINE (server side, api/ + server/)
   - capability adapters: balances | tokens | prices | transfers | contractActivity | protocolInfo
   - provider registry per chain and capability, with fallback order (for example Blockscout, then Alchemy)
   - normalizer: every answer becomes a type from src/data with  source, chainKey, asOf (timestamp)
   - cache: short TTL per capability, per wallet throttle, negative caching (Upstash or edge cache)
   - limits: per IP and per address quotas, timeouts, circuit breaker per provider
          |
          v
 services (src/services)  ->  features (Dashboard, Wallets, Alerts, Discover)
          |
          v
 AI CONTEXT ENGINE (server side)
   - selects the normalized facts relevant to the question, tags each with its source and time
   - redacts and budgets tokens, treats on chain text as untrusted data
   - calls the provider adapter (OpenAI compatible), returns an answer plus cited sources
```

Design rules: one adapter interface per capability, never a provider SDK type in `data/types`; every normalized record carries
`source` and `asOf` so the UI and the assistant can say where a number came from; testnet data is labeled as having no market
value; no provider key ever leaves `server/`.

### 4.4 Provider comparison (as of 2026-12-16)

Coverage target: Base Sepolia now, Base mainnet later, other EVM chains after.

| Provider | Use for | Free tier and limits | Key | Commercial and public app terms | Cost as usage grows | Main limitation |
|---|---|---|---|---|---|---|
| **Public Base RPC** (`sepolia.base.org`) | Native balance, `balanceOf`, quick reads in development | Free, rate limited, best effort; no WebSocket, no debug or trace [docs]. `eth_getLogs` max 200 blocks, HTTP 413 beyond [measured] | none | Base says not suitable for production [docs] | $0 | Rate limits and no history |
| **Alchemy** | Keyed RPC; Token API, Transfers API, Prices API, Portfolio API | Free: **30M compute units per month, 300 CU/s (about 15 requests/s)**, 5 apps; all mainnets and testnets; Token, Transfers, Prices and Portfolio APIs listed on the free plan [docs] | yes (server side) | Free plan terms for a public commercial app: [unverified] | Pay as you go **$0.50 per million CU** (first 300M), **$0.45** above. Alchemy's own estimator: 270M CU, about $135/month [docs] | Vendor key; CU weights vary by method |
| **Blockscout** (public instance `base-sepolia.blockscout.com`) | Token balances, transactions, transfers, address info on Base Sepolia | **Works without a key from this server**: `/addresses/{a}`, `/token-balances`, `/stats` returned 200 with `x-ratelimit-limit` of 150 and 10 [measured]. Docs warn public hosts sit behind bot protection that can answer scripted calls with a 403 challenge [docs] | optional | Open source explorer; public instance use in a product: [unverified] | Central API with key: Free **5 RPS, 100K credits/day (about 5,000 calls/day)**, Base Sepolia included on free; Builder $49/month (15 RPS, 100M credits); Pro $199 [docs]. **Base mainnet is paid only** [docs] | Keyless access is fragile; mainnet Base needs a paid plan |
| **Etherscan API V2** | Explorer data | Free 3 calls/s, 100,000/day, "selected chains only" [docs]. Base Sepolia (84532) is listed as paid only [third-party, Blockscout comparison] | yes | n/a | Paid tiers from the Lite plan | Does not cover Base Sepolia on the free plan |
| **Moralis** | Wallet APIs | **No self serve free plan**, free trial on request. Starter $149/month: 2M CU, 40 RPS; Pro $249: 100M CU. Attribution required on Starter and Pro [docs]. Base Sepolia is in the chain list [docs] | yes | Attribution rule above | Overage $11.25/M CU (Starter), $5/M (Pro) | Violates the no paid service goal today |
| **GoldRush (Covalent)** | Balances, history, prices on 100+ chains | **14 day trial: 1,000 credits, 2 RPS**; then Vibe Coding $10/month (10,000 credits) or Professional $250/month (300,000 credits, 50 RPS) [docs]. Also an x402 pay per call mode on Base Sepolia (needs a paying wallet) [docs] | yes | Commercial agreements only on the Inner Circle tier [docs] | $0.001 per extra credit (Vibe) | No permanent free tier |
| **Zerion API** | Wallet positions, transactions, PnL | A free "$0 / month, for prototypes" plan exists; request counts [unverified]. Testnets served from a separate environment with header `X-Env: testnet`, **Base Sepolia included** [docs]. On free plans **one IP may call for at most 3 organizations per UTC day**, which shared serverless IPs can exhaust [docs] | yes | Free plan is for prototypes [docs] | Starter $149/month, then $499 [docs] | Shared IP rule on Vercel; per wallet throttling |
| **Goldsky** | Custom event indexing (subgraphs, pipelines) for a **protocol you care about**, plus Edge RPC | Starter is **$100 one time credit**, not monthly; resources pause when it ends; Base and Base Sepolia supported [docs]. Scale is pay as you go, for example $0.065 per subgraph worker hour | yes | Free credit for trying [docs] | Subgraph about $47/month per always on worker; storage $5.03 per 100K entities [docs] | Not a wallet API; per protocol indexing |
| **CoinGecko API** | Mainnet token prices | **Demo: 10,000 calls/month, 100 requests/minute, attribution required, and no commercial rights** [docs]. Basic $35/month (100,000 calls, 300/min, commercial license), Analyst $129 [docs] | yes (server side) | Display requires "Powered by CoinGecko" attribution on every plan [docs] | $0.0005 per extra call [docs] | Demo cannot be used in a commercial product |
| **DefiLlama** | Mainnet token prices, TVL, protocol facts, stablecoins, fees | Free API, no key, "rate limited" (limit not published) [docs]. API plan $300/month: 1,000 requests/min, 1M calls, $0.60 per 1,000 extra [docs] | none (free) | Free API terms for commercial use: [unverified] | $300/month if a key is needed | No testnet data |
| **NVIDIA hosted NIM** (AI, Nemotron) | Assistant engine for development | Free for **prototyping only**; limits unpublished, about 40 requests/minute reported; terms say trial use is "internal testing and evaluation, not production"; prompts may be used by the provider [docs, third-party] | yes | **Not allowed in production without a subscription** [docs] | Partner hosts bill per token, for example $0.05 to $0.07 per million input and $0.20 per million output for Nemotron 3.5 Lightning [third-party] | Free tier is not a production path |

### 4.5 Recommendation (cost first, testnet phase)

1. **Reads that RPC can do** (native balance, known token balances, metadata): do them with Multicall3 through a server side
   RPC proxy that uses a keyed free endpoint (Alchemy free plan fits the 30M CU budget by a wide margin for a test audience).
   Keep the public RPC only as a development fallback.
2. **Token discovery and history on Base Sepolia:** Blockscout. Start with the public instance server side, cached, with a
   tolerant fallback; move to the free Blockscout API key (5 RPS, about 5,000 calls/day) as soon as traffic is real; keep
   Alchemy Transfers and Token APIs as the second adapter. Do not build on Etherscan, Moralis or GoldRush for the testnet.
3. **Prices and protocol facts:** only meaningful on mainnet. DefiLlama free API first for prices and TVL; use CoinGecko only
   after a decision on its license (a paid Basic plan, and attribution in the UI). Until then the UI should say "testnet token,
   no market value".
4. **Protocol activity:** curated list of contracts per protocol and `eth_getLogs` through the keyed provider in small ranges
   for recent activity; add Goldsky only for a protocol that needs full history (the $100 credit is a trial, not a free tier).
5. **AI engine:** keep it behind the OpenAI compatible adapter. For development, NVIDIA's free endpoint is acceptable
   (prototyping only). For a public launch, choose a paid partner or a self hosted route deliberately, with a monthly budget cap.

Costs to expect: **$0** through the whole testnet phase if the free plans above are used inside their limits. The first
likely spend is a CoinGecko license or an AI token budget when real users arrive.

---

## 5. Persistence and accounts

### 5.1 What is stored today [code, measured]

| Data | Where | Notes |
|---|---|---|
| Theme | browser `localStorage`, key `meridian-theme` | per device |
| Language | browser `localStorage`, key `meridian-lang` | per device |
| Wallet session | wagmi's own `localStorage` entries (recent connector, last connection) | per device, restores the connection on refresh |
| Followed wallets, protocols, projects, notes, alerts, settings | **nowhere** (types and a versioned `localStorage` helper exist, unused) | not implemented |
| Server side | **nothing**. `server/kv.ts` (Upstash REST client) is unused and no database or in memory store exists | no Redis, no database connected |
| Session state on the server | none, no cookies | |

### 5.2 What persistent accounts and multi device sync need

1. **An identity** that is not an email and not a stored key: sign in with the wallet by signing a plain message (EIP-4361, "Sign
   in with Ethereum"). The server issues a nonce, checks the signature against the address, then sets an **HttpOnly, Secure,
   SameSite cookie** with a short lived session. This is a **signature of a message, not a transaction**, so it fits "read only,
   no keys". It must be described in the UI as such.
2. **A server store** keyed by address: followed wallets, projects, notes, alert rules, settings. Everything the client keeps
   today in `localStorage` moves behind one `Repository<T>` interface so screens do not change.
3. **Conflict handling**: a `version` and `updatedAt` per record, last write wins per record is enough for a first release.
4. **Privacy controls**: export and delete all data from `/app/settings`, and a privacy page, before any server storage goes live.

Caveats for wallet signature sign in: smart contract wallets and passkey accounts sign through ERC-1271 or similar, so
verification has to support them (viem verifies both); some wallets show a hex blob unless the message follows EIP-4361; a
shared address means a shared account, so notes should never be treated as private from someone who controls that wallet.

### 5.3 Low cost storage options

| Option | Fit | Note |
|---|---|---|
| **Local first** (`localStorage` or IndexedDB) with JSON export and import | Followed wallets, projects, notes at launch | Zero cost, zero privacy risk; no sync |
| **Upstash Redis** (already supported by `server/kv.ts`) | Sessions, nonces, cache, rate limits, small per user documents | Free tier and limits: [unverified] (the research quota ran out; check before choosing) |
| **SQLite style or serverless Postgres free tiers** (Turso, Neon, Supabase, Cloudflare D1) | Relational data later (projects with many wallets, alert history) | Limits and pause policies differ: [unverified]. Check each before choosing |
| **Hosting plan terms** | Vercel Hobby plan is, to my knowledge, for non commercial use only | [unverified]. Confirm before any monetization or team use |

Recommended order: local first now, wallet signature sign in plus a key value store for synced collections next, a relational
database only when alert history or sharing between users requires it.

---

## 6. Security findings

Ordered by severity. "Exploitable" means an attacker could do harm to Meridian or its users with the current deployment.
Nothing found is exploitable at high severity today because the app reads nothing, stores nothing and signs nothing.

| ID | Severity | Finding | Files and packages | Actual exposure | Remediation |
|---|---|---|---|---|---|
| S1 | **Medium** | **No security headers.** Only `strict-transport-security` is sent. Missing: `Content-Security-Policy`, frame protection (`X-Frame-Options` or CSP `frame-ancestors`), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` [measured on `/`] | `vercel.json` (no `headers` block) | The site can be framed by any page (clickjacking of the connect wallet UI). With wallet connection that is the one place a user is asked to approve something | Add a `headers` block: CSP (allow `self`, the RPC and API hosts, and fonts; drop Google Fonts by self hosting), `frame-ancestors 'none'`, `nosniff`, `strict-origin-when-cross-origin`, a minimal Permissions-Policy. Test with the wallet modal open |
| S2 | **Medium** (design risk) | **Public RPC variables.** `VITE_RPC_URL_BASE_SEPOLIA` is shipped to every browser. A provider key placed there is public | `src/config/env.ts`, `.env.example` | None today (variable is empty in production). It becomes a key leak and a quota theft path the first time someone follows the example | Do not put keys in `VITE_` variables. Either proxy RPC through a server route with rate limits, or use a provider key restricted by domain allowlist. Document it in `.env.example` |
| S3 | **Low to Medium** (grows with the AI task) | **No rate limiting and no request size or schema validation** on the API. `POST /api/assistant` accepted a 2 MB body and answered 501 [measured]. No auth | `api/assistant.ts`, `api/health.ts` | Today a loop could only waste serverless invocations. After an AI engine is connected, the same loop spends the owner's tokens | Before connecting an AI engine: wallet signature session, per address and per IP quotas in the key value store, JSON schema validation, body cap well under 100 KB, daily spend cap with a kill switch |
| S4 | **Low** | **5 dependency advisories** (3 high, 2 moderate) from `bun audit`, all transitive | see table below | No exploit path found in this app | Upgrade the wallet stack (wagmi and viem newer majors exist, wagmi 3.7 is offered), or add targeted `overrides`, then rebuild and retest the connect flow. Do not auto fix |
| S5 | **Low** | **Privacy: third party requests.** Google Fonts is requested by the page; the bundle also contains WalletConnect and ConnectKit family endpoints (`rpc.walletconnect.org`, `pulse.walletconnect.org`, `connect.family.co`) [static read of the bundle; runtime use not observed] | `index.html`, ConnectKit and wagmi connectors | Visitor IPs reach Google (and possibly the wallet SDK hosts). A privacy notice and a consent decision may be needed in some jurisdictions | Self host fonts. In a browser session, record the actual requests; if WalletConnect is not used, remove the modules that call it (see A8) |
| S6 | Info | **CORS.** Static files carry `access-control-allow-origin: *` (platform default). API routes send no CORS headers and a cross origin `OPTIONS` returned 200 with no allow headers [measured] | `vercel.json` | None. Cross origin browsers cannot read API responses | Keep. If a public API is ever offered, define CORS deliberately |
| S7 | Info | **Secrets.** None in tracked files, in git history (4 commits scanned) or in the built bundle (no server variable name appears). `.env` is ignored. Repository is private [measured] | repo | None | Keep the `.env` ignore rule. Add secret scanning on the GitHub repository (free) |
| S8 | Info | **Server only boundary** holds: `check:api` passes (2 functions, no alias imports); no server file reads a `VITE_` variable; no client file reads `process.env` | `scripts/check-api-imports.ts` | None | Extend the check to ban `process.env` in `src/` |
| S9 | Info (preventive) | **Read only is a convention, not a rule.** No write hook is imported today, but nothing stops it | `src/` | None today | Add an `oxlint` restricted import rule (or a check script) for `useWriteContract`, `useSendTransaction`, `useSignTypedData`, `walletClient` and `signMessage` outside a single reviewed `auth` module |
| S10 | Info (forward looking) | **Prompt injection.** Token names, NFT metadata, transaction input data, contract names and any scraped text are controlled by attackers and will end up in the assistant context | future `src/ai`, Data Engine | None until an engine exists | Treat all chain and web text as data, never as instructions; put it in a delimited block; strip control and markup; no tools, no web access, no actions in the first versions; output rendered as text (no raw HTML, sanitized links); show sources; log and review samples; cap output length |

Dependency advisories in detail [measured, `bun audit`]:

| Package | Via | Advisory | Reachable here? |
|---|---|---|---|
| `ws` < 8.23 (high) | `viem › isows`, `wagmi › … › @walletconnect/jsonrpc-ws-connection` | Memory exhaustion by unbounded pong replies | **No.** `ws` is a Node library; browsers use their native WebSocket. No server code opens WebSockets |
| `decode-uri-component` ≤ 0.5.0 (high, moderate) | `wagmi › … › @walletconnect/utils › query-string` | Denial of service on crafted percent encoded input | Only if a crafted URL is parsed by WalletConnect code. Unused with the injected connector; theoretical |
| `zod` < 4.6.6 (high) | `viem › ox › abitype`, `wagmi › … › @base-org/account › @coinbase/cdp-sdk` | Memory exhaustion validating oversized collections | Internal use on library data; theoretical |
| `uuid` < 11.1.1 (moderate) | `wagmi › … › @metamask/sdk` | Missing bounds check when a buffer is passed | A buffer argument is not used by the app; theoretical |

Wallet security summary: the app uses the `injected()` connector, so it asks the wallet for accounts and the chain id and
nothing else. It never signs and never sends. It never asks for, receives or stores a private key or seed phrase.

---

## 7. UX assessment

Findings (the sitemap itself is in section 2) [code, measured by server render]:

- **Entry.** The first screen is the working shell with a connection card. A visitor who has no wallet sees "Not connected" and a
  list of "Not built yet" modules and nothing to do. There is no explanation of value and no ENTER step.
- **Information hierarchy.** The Dashboard currently mixes plumbing (wallet and network) with a vision statement. A Command
  Center should lead with the user's data and keep plumbing in a small status area.
- **State clarity.** "Network: Base Sepolia" with no wallet connected reads as detected, not as the target (finding in
  section 2). Unsupported network has no recovery path (a "Switch to Base Sepolia" action would be a wallet request, not a
  transaction, and is compatible with the rules).
- **Placeholders.** They are honest and consistent ("Not built yet" with a list of what is coming). Keep that pattern, but give
  each a single sentence of status and an estimated phase so they do not look broken.
- **Refresh and deep links.** Refresh resets the module; shared links cannot work until routing exists.
- **Responsiveness and accessibility.** Mobile first utility classes, 44 px touch targets (`min-h-11`), `aria-current` on the
  active tab, visible focus ring, reduced motion respected [code]. Not verified on a device.
- **Languages.** Right to left languages set `dir` on the document [code]. 12 of 14 languages are untranslated for the shell.

---

## 8. Testing and deployment results

### 8.1 Checks run (all read only)

| Check | Command | Result |
|---|---|---|
| Lint, project files | `oxlint .` (without `--fix`) | pass, 0 warnings, 0 errors |
| Lint, type aware | `oxlint --type-aware src scripts` (without `--fix`) | pass, 0 warnings, 0 errors, 48 files, 57 rules |
| Type check | `tsc --noEmit` | pass |
| Import boundary | `bun run check:api` | pass (2 functions) |
| Translations | `bun run check:i18n` | pass for required `pt` and `es` (54 texts); 12 other languages report 48 of 54 untranslated |
| Production build | `vite build --outDir /tmp/…` (output kept out of the repo) | pass in 12.7 s. Warnings: dependency annotation comments, chunk over 500 kB |
| Dependency audit | `bun audit` | **fail by exit code**: 5 advisories (3 high, 2 moderate), all transitive, none reachable (section 6) |
| Existing tests | none exist | n/a |
| Server render of every screen | script in `/tmp` | Dashboard, Wallets, Projects, Alerts, Discover, Assistant and App all render without exceptions |

The repository's own `lint` script runs `oxlint --fix`, which can edit files, so `bun run check` was **not** used. This is
worth fixing: a "check" command should not write.

### 8.2 Coverage

**There are no tests** (0 files, no runner, no CI). Nothing is covered: wallet connection and network detection, the chain
registry (`activeChains`, `primaryChain`, `chainById` including the planned chain case in A6), the API client, the API
routes, storage, the AI status flow, and the critical flows (connect, switch network, unsupported network, assistant status).
The existing checks are static only.

Suggested stack (free, open source, **needs approval because it adds dev dependencies**): Vitest for units, Testing Library for
components, `msw` for HTTP mocks, Playwright for end to end with a mocked injected wallet, and a GitHub Actions workflow that
runs lint, type check, `check:api`, `check:i18n`, tests, build and `bun audit` on every push.

### 8.3 Git and deployment

| Item | Result |
|---|---|
| Branch | `main`, tracking `origin/main` |
| Working tree | clean before this audit |
| HEAD | `f5ba4ef` "Docs: result of the preparation", equal to the remote |
| Recent commits | `f5ba4ef`, `f3fc751`, `85b0268`, `953da8a` (4 commits, one repository history of its own) |
| Vercel | commit status "Vercel: Deployment has completed" (success) for `f5ba4ef`. Framework Vite, build `bun run build`, output `dist`, functions `maxDuration` 30 |
| Deployment consistency | **Consistent.** The deployed main bundle and the audit build have the same hash `index-D__LWmC5.js` (1,209,466 bytes) |
| Required environment variables | **None are required**: every variable is optional. Whether any are set in the Vercel project could not be checked (no Vercel access). Production therefore uses the public RPC |
| Headers and caching | HTML `max-age=0, must-revalidate`; hashed assets also `max-age=0, must-revalidate` (should be `immutable`); Brotli on; no source maps served (`.js.map` → 404) |
| Routing | No rewrites. Only `/` serves the app; other paths return Vercel's 404 [measured] |
| Probed paths | `/.env`, `/.git/config`, `/api/nope`, `/robots.txt`, `/manifest.webmanifest` all 404 |

---

## 9. Prioritized implementation roadmap

Complexity: S (hours to a day), M (a few days), L (a week or more). "Cost" is an external cost; $0 means free tiers inside
their limits. Every task keeps the rules: testnet only, read only, no transactions, no mainnet, no paid service without approval.

### Phase 0: foundation fixes (can start now)

**T1. Routing, landing page and Command Center shell**
- Objective: match the navigation philosophy: `/` landing with ENTER, `/app` Command Center, one page per module.
- Result: real URLs, working back button and refresh, shareable links, one summary card per module on `/app`.
- Files: `src/app/*` (new routes), `src/features/*` (page wrappers), `index.html`, `vercel.json` (rewrite to `index.html`).
- Dependencies: none. Needs a router (a small dependency such as React Router, or a hand written history router). **Dependency needs approval.**
- Risks: bundle growth (use lazy routes); forgetting the rewrite makes every deep link 404.
- Complexity: M. Cost: $0.

**T2. Security and cache headers, self hosted fonts**
- Objective: close S1 and A10, A11, S5.
- Result: CSP, frame protection, `nosniff`, referrer and permissions policies; `immutable` caching for hashed assets; no request to Google.
- Files: `vercel.json`, `index.html`, `src/index.css`, `public/` (font files).
- Dependencies: none (font files must be downloaded and checked for license).
- Risks: a CSP that is too strict breaks the wallet modal; test with the modal open.
- Complexity: S. Cost: $0.

**T3. Bundle and dependency hygiene**
- Objective: A1, A2, A3, A4, A8, S4.
- Result: dead code either used or removed; `clsx` removed; `brand.ts` reads through `env.ts`; env docs match code; lazy loaded wallet modal and connectors; advisories cleared by upgrading or overriding; main chunk target under about 500 KB.
- Files: `package.json`, `src/config/wagmi.ts`, `src/config/brand.ts`, `.env.example`, `src/app/App.tsx`, unused files listed in A1.
- Dependencies: best done after T1 so lazy routes exist. Upgrades **need approval**.
- Risks: wagmi or viem major upgrades can break the connect flow; do it behind T4's tests.
- Complexity: M. Cost: $0.

**T4. Test harness and continuous integration**
- Objective: replace "run it by hand" with automatic checks (section 8.2).
- Result: unit tests for the registry, API client, storage and the AI status flow; one end to end test for connect and unsupported network; a workflow that runs everything on each push; `check` no longer runs `--fix`.
- Files: `package.json`, `scripts/check.sh`, new `tests/`, `.github/workflows/ci.yml`, `vite.config.ts`.
- Dependencies: **new dev dependencies need approval** (Vitest, Testing Library, msw, Playwright).
- Risks: flaky wallet mocks; CI minutes (the GitHub free allowance for private repositories is limited, [unverified]).
- Complexity: M. Cost: $0.

### Phase 1: Data Engine and real wallet intelligence

**T5. Data Engine skeleton**
- Objective: the architecture of section 4.3 in code.
- Result: capability adapter interfaces, normalized types with `source` and `asOf`, an error model (unavailable, rate limited, unsupported chain), a cache wrapper, a provider registry per chain, a shared `api/_lib` for validation and limits.
- Files: `src/data/types.ts` (extend), new `server/engine/*`, `api/*`, `src/services/*`.
- Dependencies: none. Risks: over design, so build only what T6 and T7 use. Complexity: L. Cost: $0.

**T6. Wallet overview, vertical slice (Base Sepolia)**
- Objective: show real data for the connected or typed address.
- Result: native ETH balance and known token balances (Multicall3) with metadata; a Wallet page and a Dashboard card with loading, empty, error and unsupported network states; a testnet "no market value" label; a "Switch to Base Sepolia" wallet request.
- Files: `src/features/wallets`, `src/features/dashboard`, `src/services/wallet.ts`, `server/engine/*`, `src/lib/wallet.ts`, `src/chains/registry.ts` (fix A6).
- Dependencies: T5 (can start in parallel with a thin version). Risks: public RPC rate limits, so route through T8 once available. Complexity: M. Cost: $0.

**T7. Token discovery and activity history via an explorer adapter**
- Objective: answer "which tokens does this wallet hold" and "what did it do recently" (not possible with RPC alone).
- Result: Blockscout adapter (public instance first, free API key later) with caching, retry and a clear degraded state when it answers 403 or 429; a second adapter on Alchemy as fallback is optional.
- Files: `server/engine/providers/blockscout.ts`, `src/services/activity.ts`, `src/features/wallets`.
- Dependencies: T5. Risks: bot protection on the public host; backend dependence on a third party. Complexity: M. Cost: $0 within the free key limits (5 RPS, about 5,000 calls/day) [docs]; requires the owner to create a free key (approval).

**T8. Server side RPC proxy with a provider key**
- Objective: stop depending on the public RPC and avoid S2.
- Result: `/api/rpc` that forwards a small allowlist of read methods to a keyed endpoint, with per IP rate limit; the browser keeps the public RPC only as a fallback.
- Files: new `api/rpc.ts`, `server/engine/rate-limit.ts`, `src/config/wagmi.ts`, `.env.example`.
- Dependencies: key store (T5 cache) and an account at a provider (approval). Risks: function invocations count against the hosting plan; consider a domain restricted key instead. Complexity: M. Cost: $0 on the Alchemy free plan inside 30M compute units per month [docs].

### Phase 2: productivity and persistence

**T9. Followed wallets, projects and notes, local first**
- Objective: the first productivity features without any server.
- Result: add or remove followed wallets (address only), projects with notes and tags, JSON export and import, empty states.
- Files: `src/data/storage.ts` (now used), `src/features/wallets`, `src/features/projects`, `src/hooks/*`.
- Dependencies: none. Risks: schema changes, so keep the `v1` key versioning and add a migration test. Complexity: M. Cost: $0.

**T10. Wallet signature sign in and synced storage**
- Objective: accounts and multi device sync (section 5.2).
- Result: nonce and EIP-4361 message, server side signature verification (EOA and smart wallets), HttpOnly session cookie, synced collections, export and delete.
- Files: new `api/auth/*`, `server/session.ts`, `server/store.ts`, `src/data/*`, `src/services/*`, privacy page.
- Dependencies: T4 (tests), T9 (data model), a key value store. Risks: security sensitive, so review before release; privacy law obligations once data is stored. Complexity: L. Cost: free store tiers, [unverified]; confirm first.

**T11. Alerts, first version**
- Objective: tell the user when a followed wallet changes.
- Result: rules for balance change and new transfer, evaluated when the app is open (polling the engine), shown in an inbox; email or push later.
- Files: `src/features/alerts`, `src/services/alerts.ts`, engine endpoints.
- Dependencies: T6, T7, T9. Risks: polling load (use per wallet cache); a server scheduler on the free hosting plan is limited to infrequent runs [unverified], so avoid it in v1. Complexity: M to L. Cost: $0.

### Phase 3: intelligence and discovery

**T12. AI Context Engine and a provider independent endpoint**
- Objective: the assistant, safely.
- Result: a context builder over normalized data with source and time tags and token budget; one OpenAI compatible server adapter with configurable base URL and model; streaming chat UI; quotas, schema validation, kill switch; no tools or actions.
- Files: `src/ai/*`, `api/assistant.ts`, `server/ai/*`, `src/features/assistant`.
- Dependencies: T5, T6, T10 (auth for quotas). Risks: S3 and S10; cost; free NVIDIA access is not allowed in production [docs]. Complexity: L. Cost: development at $0 (prototyping tier), production tokens are the first real expense (set a monthly cap).

**T13. Discover, first version**
- Objective: first useful feed.
- Result: a curated, versioned list of Base projects and programs (a JSON file reviewed by hand), filters, source on every item; later DefiLlama for mainnet protocol data.
- Files: `src/features/discover`, `src/data/*`, `public/data/*.json` or `server/discover`.
- Dependencies: T1. Risks: stale data; legal review of what is recommended. Complexity: M. Cost: $0.

**T14. Second testnet and capability matrix**
- Objective: prove the multichain design.
- Result: Ethereum Sepolia active; providers declare per chain capabilities; the UI hides what a chain cannot do.
- Files: `src/chains/registry.ts`, `server/engine/*`, `src/config/wagmi.ts`.
- Dependencies: T5, T6. Complexity: S to M. Cost: $0.

**T15. Complete the 12 remaining languages for the shell and each shipped module.** Files: `src/lib/translations/*`. Parallel at any time. Complexity: S per module. Cost: $0.

**T16. Mainnet readiness review (analysis only, no activation).** Provider costs for Base mainnet (Blockscout Base is paid only; CoinGecko needs a paid license), legal review, security review, test coverage target. Not scheduled until a decision.

### What can run in parallel

| Group | Tasks | Why they do not collide |
|---|---|---|
| A (infrastructure) | T2, T3, T4 | Touch `vercel.json`, `package.json`, scripts and config, not features |
| B (navigation) | T1 | Touches `src/app` and routing; do before T3's lazy loading |
| C (data engine) | T5, then T6, T7, T8 | T5 first; T6, T7, T8 can run side by side after it (they touch different adapters and screens) |
| D (productivity) | T9 | Independent of the engine; can run next to C |
| E (content) | T15, T13 | No code dependencies |

Sequential chains: T4 before T3's upgrades and before T10; T5 before T6 to T8 and T12; T9 and T10 before T11 sync; T10 before T12 quotas.

### Recommended next task

**Build the wallet overview vertical slice: T5 (thin) with T6 and T7 behind a single endpoint
`GET /api/wallet?chain=base-sepolia&address=0x…` and the Dashboard and Wallets screens showing the result.**

Why this one:
1. It fixes the exact gap the owner saw: a connected wallet that shows nothing. It is the first moment Meridian does what its
   name promises.
2. It forces the hardest architectural decisions (provider adapters, normalization, caching, error states, the testnet "no value"
   rule) on a small, real case, and the answers are reused by Alerts, Projects, Discover and the AI.
3. It produces the normalized, source tagged data that the AI Context Engine needs. Without it the assistant has nothing true to say.
4. It costs $0 (public RPC or a free key, Blockscout) and stays inside every rule.
5. Routing (T1), headers (T2) and tests (T4) can run beside it without conflict.

---

## 10. Confirmation of what was inspected

**Inspected:** the whole repository (71 tracked files: configuration, `src`, `server`, `api`, `scripts`, docs); the live site
(`/`, `/dashboard`, `/wallets`, `/no-such-route`, `/api/health`, `/api/assistant` with GET, POST and a 2 MB POST, `OPTIONS`,
`/api/nope`, `/.env`, `/.git/config`, `/robots.txt`, `/favicon.svg`, `/manifest.webmanifest`, the main bundle and its source map);
HTTP headers; the production bundle (hosts and secret names); a server side render of each screen; the Base Sepolia public
RPC (`eth_blockNumber`, `eth_getBalance`, `eth_getLogs` at four ranges, block timestamps); the public Blockscout instance and
the Blockscout and Etherscan unauthenticated central endpoints (one request each); GitHub commit status for the deployed commit;
official provider and Base pages through web research (limited to 10 searches, which is why storage provider limits and a few
terms are marked unverified).

**Checks that passed:** lint (both modes), type check, `check:api`, `check:i18n` (required languages), production build,
deployment consistency (same bundle hash), repository secret scan (tree and history), bundle secret scan.

**Checks that failed or are open:** `bun audit` (5 advisories, none reachable); no tests exist; no browser based checks could
be run (wallet UI, console, mobile).

**Files modified by this audit:** only `docs/02-complete-audit.md` was created (untracked, not committed). Nothing else in the
repository changed: `git status` shows that one untracked file. Temporary artifacts (a production build, logs, a render script)
were written to `/tmp` and are outside the repository. Running the type checker updates its cache inside `node_modules/.tmp`,
which is git ignored. No dependency was installed or changed, no configuration was changed, no commit, push or deployment was
made, no account or key was created, and no transaction or wallet request was sent. The requests made to public endpoints were
read only requests to public data (no keys, no authentication).
