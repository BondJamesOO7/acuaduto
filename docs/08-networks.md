# Networks, sources and what was verified

Registry: `src/shared/networks.ts` (one list, shared by the screens and the server). Readers: `server/networks/` (EVM, Solana, Sui,
Cardano, each in its own terms). Base Sepolia keeps the wallet engine and the analysis. Verified on 2026-12-18 with
`bun run scripts/verify-networks.ts`: real, read-only calls to public sources, no keys, no accounts, public addresses only.
Re-run it to re-check any network; the state in the registry is only as good as that script.

## States

| Network | Family | State | Balance | Tokens | Activity | Analysis |
|---|---|---|---|---|---|---|
| Base Sepolia | EVM (84532) | active | yes | yes | yes | yes |
| Ethereum Sepolia | EVM (11155111) | active | yes | yes | yes | no |
| Ethereum | EVM (1) | limited | yes | limited (times out on very active addresses) | limited (slow on very active addresses) | no |
| Base | EVM (8453) | limited | yes | no | no | no |
| Avalanche C-Chain | EVM (43114) | limited | yes | limited (2 req/s, 10,000/day) | limited (same) | no |
| BNB Smart Chain | EVM (56) | limited | yes | no | no | no |
| HyperEVM | EVM (999) | limited | yes | no | no | no |
| Solana | Solana | limited | yes | limited (mint and amount) | limited (signature, time, result) | no |
| Sui | Sui | limited | yes | limited (coin type and amount) | limited (digest, time, result) | no |
| Cardano | Cardano (mainnet) | limited | yes | limited (policy, name, quantity) | limited (hash, block, time) | no |

No network is "planned" or "unavailable" in the registry: each one has at least a verified balance read. A capability that is missing
is marked per capability with the reason. The analysis (sessions, patterns, alerts, assistant) exists for Base Sepolia only.
Networks that were not asked for (Gnosis, zkSync, Linea, Scroll, Mantle, Celo, opBNB, BNB Greenfield, Avalanche X/P-Chain and L1s,
HyperCore) are not in the registry. HyperEVM is the EVM environment only.

## Sources, limits and conditions

- Public JSON-RPC (balance, all EVM): Base `mainnet.base.org`, Ethereum and Sepolia `publicnode.com`, Avalanche `api.avax.network`,
  BNB `bsc-dataseed.binance.org`, HyperEVM `rpc.hyperliquid.xyz/evm`. The chain id is checked before the first balance is trusted.
- Blockscout public API (Ethereum, Ethereum Sepolia, Base Sepolia): keyless, rate limited (the response reports it), no formal terms
  page found. Ethereum's token list timed out (18 s) for a very active address.
- Routescan keyless API (Avalanche): 2 requests per second, 10,000 per day. The free plans ask for a visible "Powered by Routescan.io APIs"
  mention; the screen shows it for Avalanche. Routescan does not support Base, BNB or HyperEVM; its Blockscout-compatible API is paid only.
- Solana public RPC: free, limited per IP and per method (10 requests per method window for signatures and token accounts); no
  availability promise. Not meant for heavy use.
- Sui GraphQL (`graphql.mainnet.sui.io`): the older public JSON-RPC was called and answers "deprecated", so it is not used. GraphQL is
  public, rate limited, no availability promise. Short Sui addresses are refused, not padded.
- Koios public tier (Cardano): no key, 5,000 requests per day, 100 per 10 seconds, 1 KB request bodies; its terms permit commercial and
  automated use within those limits. Only Shelley mainnet addresses (`addr1...`) are read.
- Not usable: `base.blockscout.com` answers a server request with a bot challenge (HTTP 403); BNB and HyperEVM explorers need keys; no
  keyless history source was found for Base, BNB or HyperEVM.

## Verified by real reads (output of the script, 2026-12-18)

```
ethereum-sepolia  balance ok | tokens ok 50 + page 2 ok (50) | activity ok 50 + page 2 ok (50)
ethereum          balance ok | tokens ERROR provider_timeout (18 s) | activity ok 50 + page 2 ok (50) (3.6 s)
base              balance ok | tokens, activity: not offered
avalanche         balance ok | tokens ok 25 + page 2 ok (25) | activity ok 25 + page 2 ok (25)
bnb               balance ok | tokens, activity: not offered
hyperevm          balance ok | tokens, activity: not offered
solana            balance ok | tokens ok 50 | activity ok 25 + page 2 ok (25)
sui               balance ok | tokens ok 2 | activity ok 25 + page 2 ok (25)
cardano           balance ok | tokens ok 50 | activity ok 25 + page 2 ok (3)
```

Base Sepolia was verified earlier through the wallet engine (see docs/03 and docs/07). Explorer links point to BaseScan, Etherscan,
Snowtrace, BscScan, HyperEVMScan, Solana Explorer, Suiscan and Cexplorer; several of them answer scripts with a bot challenge, so their
pages were not opened by the checks (the links are built from validated identifiers only).

## Identity and scope

An account is a network and a native address. Cache keys, query keys, conversations and answers carry the network scope
(`eip155:1`, `solana:5eykt4...`, `sui:4btiui...`, `cardano:764824073`), so the same EVM address on two networks is two accounts that never
share a reading. Addresses are validated in their own family (EVM checksum, Solana base58 of 32 bytes, Sui 32 bytes of hex, Cardano bech32
with checksum) and are never converted between families. Records keep their own identifiers: transaction hash, Solana signature, Sui digest,
Cardano transaction hash. Cardano transactions are listed by hash, block and time, not as transfers.

## The screens

A bar under the navigation always shows the network (its own logo and colour), its state, and the address with where it came from
(connected wallet or public address). "Look up an address" takes a public address and a network, read only. For Base Sepolia the whole
product works on a looked-up address (the wallet engine and the analysis accept any address). For the other networks Wallets shows
balance, tokens and activity, each loading and failing on its own, and the other modules say the analysis is not built for that network.
A failed section says why; it is never shown as zero or empty.

## Logos

From the open web3icons set (MIT): `src/assets/networks/*.svg`. Each chain has its own mark; testnets reuse their chain's mark and say
"testnet"; "EVM" is only a family tag. Logos and names remain the property of their projects.

## What depends on authorisation

- History and tokens for Base, BNB Smart Chain and HyperEVM need a provider key (for example an Etherscan-family key or an indexer plan).
- A Routescan key would remove the attribution requirement and raise the limits; a Koios free-tier key raises 5,000 to 50,000 per day.
- A paid RPC or indexer plan for Solana, Sui or Ethereum would remove the public limits.
- The analysis for another network needs its own normalisers and a decision on which indexer to rely on.
