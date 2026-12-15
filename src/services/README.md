# services

How the frontend gets data. A service is a small module with typed functions: it calls `api()` (the serverless functions)
or a public client from the chain registry, and returns the types of `src/data/types.ts`. Screens in `features/` call
services and never call `fetch` or a provider SDK themselves.

Planned services: `portfolio` (balances and positions of followed wallets), `activity` (recent onchain activity),
`protocols` (facts about a protocol), `opportunities` (discovery feed). None is built yet.
