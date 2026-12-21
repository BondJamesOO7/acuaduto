# The Web3 constellation (phase 1: structure)

The Networks page opens on a picture: the Web3 core in the middle, six orbits around it, three planets on each orbit, eighteen
planets in all, each with the logo of its network. This phase is only the structure. Nothing here reads data.

## Where things are

| What | File |
| --- | --- |
| The 18 networks, their orbit and slot, stable ids, logo, integration | `src/features/planets/constellation/config.ts` |
| The shape of the six orbits and the place of each planet (plain numbers) | `src/features/planets/constellation/geometry.ts` |
| The Web3 core | `.../constellation/Core.tsx` |
| The six orbit lines | `.../constellation/Orbits.tsx` |
| One planet (sphere, logo disc, halo, link or not) | `.../constellation/Planet.tsx` |
| The whole picture and the zoom into a planet | `.../constellation/Constellation.tsx` |
| Logos | `src/assets/networks/*.svg`, mapped in `src/features/network/logos.ts` |
| Colours | CSS variables at the end of `src/index.css` (dark by default, light overrides) |
| Used by | `NetworksOverview` in `src/features/networks/index.tsx` |

The older `PlanetSystem` (planets sized by share of value) is untouched. It still draws the distribution of the Wallets overview.

## The 18 networks

| Orbit | Planets (slot 0, 1, 2) |
| --- | --- |
| 1 Ethereum and scaling | Ethereum, Arbitrum, Polygon |
| 2 EVM ecosystem | Base, BNB Chain, Avalanche |
| 3 Independent ecosystems | Solana, Sui, Cardano |
| 4 Emerging ecosystems | HyperEVM, Arc, Robinhood Chain |
| 5 Other networks | NEAR Protocol, THORChain, TRON |
| 6 Test networks | Base Sepolia, Ethereum Sepolia, Arc Testnet |

15 main networks, 3 test networks, which sit only on orbit 6. The grouping is a way to organise the picture. It says nothing about
size, volume or importance.

Ids are stable. When the product reads a network, the id is its registry key (`ethereum`, `base`, `hyperevm`, `base-sepolia`...), so a
planet can open its page without a lookup table. The other eight have ids of their own (`arbitrum`, `polygon`, `arc`, `arc-testnet`,
`robinhood-chain`, `near`, `thorchain`, `tron`) and no registry entry: they are `planned`. `integrationOf()` reads the registry, so a
planet can never claim more than the product does. Today: 10 planets are `active` or `limited` and open their network page, 8 are
`planned`, are drawn like the others and open nothing (their spoken label says "not available yet").

The registry was not changed. Adding a network to the registry is a separate step that needs a reader, a source and a decision.

## Geometry

Each orbit is written as a radius for every angle: a flattened ellipse (flattening 0.89 to 0.94), tilted by its own angle (-13 to +16
degrees), with two soft ripples of about 1% each. So the lines are organic and all different, no two cross (the closest they come is
about 40 units in a 1000-unit picture; a test keeps this above 24), and a planet placed at an angle sits exactly on its line.

Slots are at 12, 4 and 8 o'clock plus a turn that belongs to each orbit: +8, -24, +24, -8, +40, -40 degrees. The turns alternate sides and are
all different modulo 120 degrees, so no two orbits line up along a radius (the smallest angle between planets of different orbits is 16 degrees).
A planet is a little larger lower on the screen (up to 6%), a hint of depth. The smallest gap between two planets is 24 units, and the
closest planet is 27 units from the core.

## Look

The reference image sets the look: dark space, dashed teal orbits, teal planets with a pale cyan rim, a lavender outer orbit for the
test networks, a warm Web3 core. The logo sits on a small disc in the middle of the planet so every mark stays readable (a white disc,
a dark one for the lime Robinhood mark and the green NEAR mark). Test networks have the cool lavender tone and a faint halo.
No text is drawn around the planets. In the dark theme the picture is the space scene. In the light theme it is the same scene on the
teal page, with darker lines. Both use the global tokens; there is no theme of its own.

## Responsive

One SVG that scales with its container. The six orbits and eighteen planets are always drawn. On a phone (width up to 599 px, or height
up to 500 px, which covers landscape) the planets are drawn 22% larger in the same places (still no overlap, tested) so the logos stay
legible. The picture is never taller than the screen minus the header, except in landscape, where it keeps a minimum of 460 px and the page
scrolls. No horizontal scroll.

## Logos

All come from the open web3icons set (MIT), branded versions: Arbitrum One, Polygon, Arc, Robinhood, NEAR Protocol and TRON from the
networks folder, THORChain from the RUNE token mark (RUNE is THORChain's native asset and its brand mark; the set has no separate network
file). The eight that already existed are unchanged. A test network uses the mark of its chain (Base Sepolia the Base mark, Ethereum
Sepolia the Ethereum mark, Arc Testnet the Arc mark), so those marks appear twice in the picture by design. No logo was drawn or altered.
To replace any mark by an official brand-kit file, drop an SVG with the same name in `src/assets/networks/`.

## Ready for the next phases (not built)

Each planet is a real element with `data-network`, `data-orbit`, `data-slot`, `data-kind` and `data-integration`, a stable id, its own
placement, and a link when it can be opened. The pieces are separate (core, orbits, planet), so entry effects, per-planet motion, the
navigation to the pages of the eight new networks and any data can be attached without redrawing. Not built here: individual animations,
entry effects, pages for the eight planned networks, wallet queries, API integrations, readers.

## Tests

`tests/planets/constellation.test.tsx`: 6 orbits, 3 planets each, the exact membership of every orbit, 15 + 3 networks, test networks only
on orbit 6, a logo for each planet, ids equal to registry keys, honest integration, organic orbits that never touch, distinct turns without
radial alignment, slots near 12/4/8, distances, planets exactly on their lines, enlarged planets without overlap, only the core is
written text, planned planets are not links, colours from the global tokens, no service or network call in the drawing code.
