import type { Exposure } from './engine'
import type { Holding, Portfolio } from './model'
import type { ChangeReport } from './snapshots'
import { networkByKey } from '@/shared/networks'
import { familyOf } from './assetClasses'
import { exposureOf } from './engine'
import { T, type Lang } from '@/lib/i18n'
import { moneyFor } from './format'

/**
 * Answers about the portfolio, from the portfolio and nothing else. There is no model here: each answer is written from numbers
 * that were read or computed, says what they rest on, marks what is an estimate, and says what it cannot tell. It reads only:
 * nothing here moves funds, signs a message or changes a delegation.
 */
export type Intent = 'network' | 'assets' | 'staking' | 'changes' | 'protocol' | 'why' | 'wallet' | 'distribution' | 'multinetwork' | 'exposure'

export const SUGGESTED: Array<{ intent: Intent; question: string }> = [
  { intent: 'network', question: T('Which network holds most of my portfolio?') },
  { intent: 'assets', question: T('What are my biggest assets?') },
  { intent: 'staking', question: T('How much do I have in staking?') },
  { intent: 'changes', question: T('What changed since the last reading?') },
  { intent: 'protocol', question: T('Which positions are concentrated in one protocol?') },
  { intent: 'why', question: T('Why did my total value change?') },
  { intent: 'wallet', question: T('How much do I have in this wallet?') },
  { intent: 'distribution', question: T('How is my wealth spread across my wallets?') },
  { intent: 'multinetwork', question: T('Which assets appear on more than one network?') },
  { intent: 'exposure', question: T('Which wallet has the most exposure to ETH?') },
]

/** A whole-word match that also works for words ending in an accent, where \b does not. */
const words = (alts: string) => new RegExp(`(?<![\\p{L}])(?:${alts})(?![\\p{L}])`, 'iu')
const KEYWORDS: Array<[Intent, RegExp]> = [
  ['why', new RegExp(`${words('why|por ?qu[eé]|porque').source}.*${words('change|changed|mudou|mudan[cç]a|cambi[oó]|cambiado|varied|variou|vari[oó]').source}`, 'iu')],
  ['changes', words('changed|changes|change|mudou|mudan[cç]as?|cambi[oó]|cambios?|since the last|desde a [uú]ltima|desde la [uú]ltima|new assets?|novos? ativos?|nuevos? activos?')],
  ['multinetwork', words('more than one network|mais de uma rede|m[aá]s de una red|several networks|multiple networks|v[aá]rias redes|varias redes')],
  ['distribution', words('distribution|distribui[cç][aã]o|distribuci[oó]n|spread across|between my (wallets|addresses)|entre (as )?minhas (carteiras|endere[cç]os)|entre mis (carteras|billeteras|direcciones)|each (wallet|address)|cada (carteira|billetera|cartera)')],
  ['exposure', words('exposure|exposi[cç][aã]o|exposici[oó]n')],
  ['staking', words('staking|staked|stake|delega\\p{L}*|apostad\\p{L}*|rewards?|recompensas?')],
  ['protocol', words('protocols?|protocolos?|concentrat\\p{L}*|concentrad\\p{L}*|validators?|validadores?|defi')],
  ['wallet', words('this (wallet|address)|nesta carteira|esta carteira|neste endere[cç]o|este endere[cç]o|en esta (billetera|cartera|direcci[oó]n)|(how much|quanto|cu[aá]nto).*(wallet|address|carteira|endere[cç]o|billetera|cartera|direcci[oó]n)')],
  ['network', words('networks?|redes?|red|chains?|blockchains?')],
  ['assets', words('assets?|ativos?|activos?|biggest|maiores?|mayores?|largest|tokens?|top')],
]

/** The question's intent, or null when it is none of the ones that can be answered. Matching words only; it never guesses. */
export function detectIntent(question: string): Intent | null {
  for (const [intent, re] of KEYWORDS) if (re.test(question)) return intent
  return null
}

/** Names a question can use for a network, in the three languages. */
const NETWORK_WORDS: Array<[string, string]> = [['ethereum-sepolia', 'ethereum sepolia'], ['base-sepolia', 'base sepolia'], ['ethereum', 'ethereum'], ['base', 'base'], ['avalanche', 'avalanche|avax'], ['bnb', 'bnb|bsc|binance'], ['hyperevm', 'hyperevm|hyperliquid'], ['solana', 'solana'], ['sui', 'sui'], ['cardano', 'cardano'], ['ton', 'ton|toncoin'], ['tron', 'tron|trx'], ['near', 'near'], ['arbitrum', 'arbitrum'], ['polygon', 'polygon|matic'], ['robinhood-chain', 'robinhood'], ['arc-testnet', 'arc testnet'], ['arc', 'arc']]
/** The network a question names, or null. A question that names none does not get one chosen for it. */
export function networkIn(question: string): string | null {
  for (const [key, alts] of NETWORK_WORDS) if (words(alts).test(question)) return key
  return null
}
/** The asset family a question names (ETH, HYPE...), when it is one the portfolio can tell reliably. */
export function assetIn(question: string): string | null {
  for (const f of ['ETH', 'HYPE', 'BNB', 'AVAX', 'SOL', 'SUI', 'ADA']) if (new RegExp(`(?<![\\p{L}])${f}(?![\\p{L}])`, 'iu').test(question)) return f
  return words('usdc|usdt|dai|stablecoins?|d[oó]lar(es)?|usd').test(question) ? 'USD stablecoins' : null
}

export interface Answer {
  intent: Intent
  /** Facts and estimates, already written in the answer's language. */
  lines: string[]
  /** What the answer rests on. */
  basis: string[]
  /** What it cannot tell. */
  limits: string[]
}

type Tr = (text: string, vars?: Record<string, string | number>) => string

export interface Scope {
  /** Who the answer is about, by name: the addresses that are in it. */
  names: string[]
  /** The addresses counted in the portfolio that are NOT in this answer. */
  left: string[]
  /** Per address: label and its own portfolio view, for the questions that compare addresses. */
  parts: Array<{ label: string; view: Portfolio }>
  question: string
}

export function answerFor(intent: Intent, p: Portfolio, exposure: Exposure, report: ChangeReport, tr: Tr, lang: Lang, scope: Scope = { names: [], left: [], parts: [], question: '' }): Answer {
  const m = moneyFor(lang)
  const name = (k: string) => networkByKey(k)?.name ?? k
  const label = (h: Holding) => `${h.symbol ?? tr('Unnamed token')} · ${name(h.networkKey)}`
  const basis = [tr('Reading of {time}: {wallets} addresses on {networks} networks.', { time: m.time(p.generatedAt), wallets: p.wallets, networks: p.networks }), ...(scope.names.length ? [tr('Addresses in this answer: {names}.', { names: scope.names.join(', ') })] : []), ...(scope.left.length ? [tr('Left out of this answer: {names}.', { names: scope.left.join(', ') })] : []), tr('Amounts are read from the networks. Values are estimates in US dollars from DefiLlama prices.')]
  const limits: string[] = []
  if (p.coverage.failed > 0) limits.push(tr('Readings that failed: {n}. The total may be missing assets.', { n: p.coverage.failed }))
  if (p.coverage.limited > 0) limits.push(tr('Some token lists are partial, so other tokens may exist that were not seen.'))
  if (p.unpricedCount > 0) limits.push(tr('Assets without a trusted price, left out of the total: {n}.', { n: p.unpricedCount }))
  limits.push(tr('Positions inside DeFi protocols (lending, liquidity pools) are not read.'))
  const counted = p.holdings.filter((h) => h.counted && h.valueUsd !== null)
  const lines: string[] = []

  if (p.holdings.length === 0) return { intent, lines: [tr('There is nothing to answer from yet: no asset was found in the current reading.')], basis, limits }

  if (intent === 'network') {
    const top = p.byNetwork.find((n) => n.valueUsd > 0)
    if (!top) lines.push(tr('No network has a priced value in this reading.'))
    else {
      lines.push(tr('{network} holds the most priced value: {value}, which is {share} of the estimated total of {total}.', { network: name(top.networkKey), value: m.usd(top.valueUsd), share: m.pct(top.share), total: m.usd(p.totalUsd) }))
      for (const n of p.byNetwork.filter((x) => x.valueUsd > 0 && x.networkKey !== top.networkKey).slice(0, 3)) lines.push(tr('{network}: {value} ({share}).', { network: name(n.networkKey), value: m.usd(n.valueUsd), share: m.pct(n.share) }))
    }
  } else if (intent === 'assets') {
    for (const h of [...counted].sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0)).slice(0, 5)) lines.push(tr('{asset}: {amount} {symbol}, about {value} ({share}).', { asset: label(h), amount: m.amount(h, 4), symbol: h.symbol ?? '', value: m.usd(h.valueUsd ?? 0), share: m.pct((h.valueUsd ?? 0) / Math.max(p.totalUsd, 1e-9)) }))
    const top = exposure.byFamily[0]
    if (top && !top.family.includes(':')) lines.push(tr('Counting every form of it, exposure to {asset} is {share} of the priced value.', { asset: top.family === 'USD stablecoins' ? tr('Dollar stablecoins') : top.family, share: m.pct(top.share) }))
  } else if (intent === 'staking') {
    const only = networkIn(scope.question)
    const inNet = (h: Holding) => (only ? h.networkKey === only : true)
    const sum = (k: string) => counted.filter((h) => h.positionKind === k && inNet(h)).reduce((s, h) => s + (h.valueUsd ?? 0), 0)
    if (only) lines.push(tr('Staking on {network}:', { network: name(only) }))
    const delegated = sum('delegated')
    const undelegated = sum('undelegated')
    const pending = sum('pending-withdrawal')
    if (delegated + undelegated + pending === 0 && !p.holdings.some((h) => h.category === 'staking')) lines.push(tr('No staking or delegation was found for the addresses and networks read. Only HYPE (HyperCore), Sui, Cardano, TON, TRON and NEAR have a source for it.'))
    else {
      lines.push(tr('Delegated: {a}. Staking balance not delegated: {b}. Waiting to be withdrawn: {c}.', { a: m.usd(delegated), b: m.usd(undelegated), c: m.usd(pending) }))
      lines.push(tr('Together that is {value}, {share} of the estimated total.', { value: m.usd(delegated + undelegated + pending), share: m.pct((delegated + undelegated + pending) / Math.max(p.totalUsd, 1e-9)) }))
      const notCounted = p.holdings.filter((h) => h.category === 'staking' && !h.counted && h.positionKind === 'delegated')
      for (const h of notCounted) lines.push(tr('A delegation of {amount} {symbol} on {network} is shown but not added, because those funds are already in the balance.', { amount: m.amount(h, 2), symbol: h.symbol ?? '', network: name(h.networkKey) }))
    }
    limits.push(tr('For HYPE the source gives the total waiting to be withdrawn, not the release dates.'))
  } else if (intent === 'protocol') {
    const byValidator = new Map<string, number>()
    for (const h of counted.filter((x) => x.positionKind === 'delegated')) byValidator.set(`${h.networkKey}|${h.details.validator ?? h.details.pool ?? ''}`, (byValidator.get(`${h.networkKey}|${h.details.validator ?? h.details.pool ?? ''}`) ?? 0) + (h.valueUsd ?? 0))
    const total = [...byValidator.values()].reduce((s, v) => s + v, 0)
    lines.push(tr('Funds inside DeFi protocols cannot be read, so I cannot tell which protocol holds most of them.'))
    if (total > 0) {
      const [k, v] = [...byValidator.entries()].sort((a, b) => b[1] - a[1])[0] ?? ['', 0]
      lines.push(tr('What can be told: of the delegated value, {share} sits with one validator or pool on {network}.', { share: m.pct(v / total), network: name(k.split('|')[0] ?? '') }))
    }
    const stable = exposure.byClass.stablecoin
    if (stable.valueUsd > 0) lines.push(tr('Known stablecoins are {share} of the priced value. A stablecoin is not safe just for being one.', { share: m.pct(stable.share) }))
  } else if (intent === 'wallet') {
    lines.push(tr('Estimated value in {names}: {value}.', { names: scope.names.join(', ') || tr('the addresses counted'), value: m.usd(p.totalUsd) }))
    for (const n of p.byNetwork.filter((x) => x.valueUsd > 0).slice(0, 4)) lines.push(tr('{network}: {value} ({share}).', { network: name(n.networkKey), value: m.usd(n.valueUsd), share: m.pct(n.share) }))
    for (const h of [...counted].sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0)).slice(0, 3)) lines.push(tr('{asset}: {amount} {symbol}, about {value} ({share}).', { asset: label(h), amount: m.amount(h, 4), symbol: h.symbol ?? '', value: m.usd(h.valueUsd ?? 0), share: m.pct((h.valueUsd ?? 0) / Math.max(p.totalUsd, 1e-9)) }))
  } else if (intent === 'distribution') {
    const parts = [...scope.parts].sort((a, b) => b.view.totalUsd - a.view.totalUsd)
    if (parts.length < 2) lines.push(tr('Only one address is in this answer, so there is nothing to spread. Count more addresses to compare them.'))
    for (const part of parts) lines.push(tr('{name}: {value} ({share}).', { name: part.label, value: m.usd(part.view.totalUsd), share: m.pct(part.view.totalUsd / Math.max(p.totalUsd, 1e-9)) }))
  } else if (intent === 'multinetwork') {
    const by = new Map<string, Map<string, number>>()
    for (const h of counted) {
      const f = familyOf(h.networkKey, h.assetId, h.symbol)
      if (f.includes(':')) continue // a token known only by its contract on one network is not the same asset elsewhere
      const nets = by.get(f) ?? new Map<string, number>()
      nets.set(h.networkKey, (nets.get(h.networkKey) ?? 0) + (h.valueUsd ?? 0))
      by.set(f, nets)
    }
    const multi = [...by.entries()].filter(([, nets]) => nets.size > 1)
    if (multi.length === 0) lines.push(tr('No asset that can be told apart reliably appears on more than one network in this reading.'))
    for (const [f, nets] of multi) lines.push(`${f === 'USD stablecoins' ? tr('Dollar stablecoins') : f}: ${[...nets.entries()].map(([k, v]) => `${name(k)} ${m.usd(v)}`).join(', ')}`)
    limits.push(tr('Only native assets, their wrapped form and known stablecoins are matched across networks; other tokens are not, because the same name can be a different token.'))
  } else if (intent === 'exposure') {
    const asset = assetIn(scope.question)
    if (!asset) lines.push(tr('Say which asset, for example ETH, HYPE or stablecoins, and I can compare the addresses.'))
    else {
      const rows = scope.parts.map((part) => ({ label: part.label, value: exposureOf(part.view).byFamily.find((f) => f.family === asset)?.valueUsd ?? 0 })).sort((a, b) => b.value - a.value)
      const assetName = asset === 'USD stablecoins' ? tr('Dollar stablecoins') : asset
      if (rows.every((r) => r.value === 0)) lines.push(tr('None of the addresses in this answer holds {asset} with a trusted price.', { asset: assetName }))
      else {
        const top = rows[0]
        if (top) lines.push(tr('{name} has the most exposure to {asset}: {value}.', { name: top.label, asset: assetName, value: m.usd(top.value) }))
        for (const r of rows.slice(1).filter((x) => x.value > 0)) lines.push(tr('{name}: {value}.', { name: r.label, value: m.usd(r.value) }))
      }
    }
  } else if (intent === 'changes') {
    if (!report.comparable) lines.push(report.reason === 'no-earlier' ? tr('There is no earlier reading to compare with yet.') : tr('The addresses or networks changed since the previous reading, so the two are not comparable.'))
    else {
      lines.push(tr('Since {time}: {n} confirmed changes above your limits.', { time: m.time(report.from ?? ''), n: report.changes.length }))
      for (const c of report.changes.slice(0, 4)) lines.push(`${c.symbol ?? tr('Unnamed token')} · ${name(c.networkKey)}: ${c.before ?? '—'} → ${c.after ?? '—'}`)
      if (report.uncertain.length > 0) lines.push(tr('Could not be told because a source failed or was partial: {n}. They are not reported as movements.', { n: report.uncertain.length }))
    }
  } else {
    const e = report.explanation
    if (!report.comparable) lines.push(report.reason === 'no-earlier' ? tr('There is no earlier reading to compare with yet.') : tr('The addresses or networks changed since the previous reading, so the two are not comparable.'))
    else {
      const sign = (n: number) => `${n >= 0 ? '+' : '-'}${m.usd(Math.abs(n))}`
      lines.push(tr('Since {time} the total moved by {delta}.', { time: m.time(report.from ?? ''), delta: sign(e.totalDelta) }))
      lines.push(tr('From quantities, funds in or out: {q}. From price moves: {p}. Not explained: {u}.', { q: sign(e.quantity + e.appeared + e.left), p: sign(e.price), u: sign(e.unexplained) }))
    }
  }
  return { intent, lines, basis, limits }
}
