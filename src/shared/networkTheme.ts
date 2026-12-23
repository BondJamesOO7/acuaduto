/**
 * The identity of each network in the dark theme, in one place. Every screen that takes on a network's colours reads them from here.
 * `brand` is the network's own colour (glows, rings, ambient light). `accent` is the readable version of it for text and controls
 * on the dark surfaces, lifted toward white only as far as needed to reach 4.5:1 (WCAG AA). With no network selected the dark
 * theme is the neutral one in index.css.
 */
export interface NetworkTheme {
  brand: string
  /** A second colour of the network's identity, used in the ambient gradient. */
  secondary: string
}

export const NETWORK_THEMES: Record<string, NetworkTheme> = {
  ethereum: { brand: '#627EEA', secondary: '#8C9BE8' },
  base: { brand: '#0052FF', secondary: '#3C8AFF' },
  avalanche: { brand: '#E84142', secondary: '#FF7A5C' },
  bnb: { brand: '#F0B90B', secondary: '#F8D33A' },
  hyperevm: { brand: '#50D2C1', secondary: '#97FCE4' },
  solana: { brand: '#9945FF', secondary: '#14F195' },
  sui: { brand: '#4DA2FF', secondary: '#6FBCF0' },
  cardano: { brand: '#2F6FE4', secondary: '#0033AD' },
  ton: { brand: '#0098EA', secondary: '#4FC3F7' },
  tron: { brand: '#E8423A', secondary: '#FF8A80' },
  near: { brand: '#00EC97', secondary: '#7FFFD4' },
  arbitrum: { brand: '#28A0F0', secondary: '#9DCCED' },
  polygon: { brand: '#8247E5', secondary: '#B18CF2' },
  arc: { brand: '#7C5CFF', secondary: '#B7A6FF' },
  'arc-testnet': { brand: '#9A86FF', secondary: '#7C5CFF' },
  'robinhood-chain': { brand: '#CCFF00', secondary: '#9FD400' },
  'ethereum-sepolia': { brand: '#8C9BE8', secondary: '#627EEA' },
  'base-sepolia': { brand: '#3C8AFF', secondary: '#0052FF' },
}

const channel = (v: number) => {
  const s = v / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
export function rgbOf(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
export function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex)
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
const mix = (hex: string, with_: string, t: number) => {
  const a = rgbOf(hex)
  const b = rgbOf(with_)
  return toHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t])
}

/** The surface colour the accent has to be readable on in the dark theme (the lightest of its surfaces, with the ambient glow). */
export const DARK_SURFACE = '#1b2538'

/** The brand colour, lifted toward white until it reaches `min` contrast on the surface. */
export function readableAccent(brand: string, surface = DARK_SURFACE, min = 4.5): string {
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mix(brand, '#ffffff', t)
    if (contrast(c, surface) >= min) return c
  }
  return '#ffffff'
}
/** Text on a control filled with the accent: dark or white, whichever reads better. */
export const inkOn = (fill: string): string => (contrast(fill, '#07101f') >= contrast(fill, '#ffffff') ? '#07101f' : '#ffffff')

export interface PlanetVars {
  '--planet': string
  '--planet-rgb': string
  '--planet-2-rgb': string
  '--accent': string
  '--accent-hover': string
  '--accent-ink': string
}
/** The CSS variables of a network, or null when there is none. */
export function planetVars(key: string | null): PlanetVars | null {
  const t = key ? NETWORK_THEMES[key] : null
  if (!t) return null
  const accent = readableAccent(t.brand)
  return {
    '--planet': t.brand,
    '--planet-rgb': rgbOf(t.brand).join(' '),
    '--planet-2-rgb': rgbOf(t.secondary).join(' '),
    '--accent': accent,
    '--accent-hover': mix(accent, '#ffffff', 0.25),
    '--accent-ink': inkOn(accent),
  }
}
