import type { Exposure } from './engine'
import type { Holding, Portfolio } from './model'
import type { ChangeReport } from './snapshots'
import { networkByKey } from '@/shared/networks'
import { T, type Lang } from '@/lib/i18n'
import { moneyFor } from './format'

/**
 * Answers about the portfolio, from the portfolio and nothing else. There is no model here: each answer is written from numbers
 * that were read or computed, says what they rest on, marks what is an estimate, and says what it cannot tell. It reads only:
 * nothing here moves funds, signs a message or changes a delegation.
 */
export type Intent = 'network' | 'assets' | 'staking' | 'changes' | 'protocol' | 'why'

export const SUGGESTED: Array<{ intent: Intent; question: string }> = [
  { intent: 'network', question: T('Which network holds most of my portfolio?') },
  { intent: 'assets', question: T('What are my biggest assets?') },
  { intent: 'staking', question: T('How much do I have in staking?') },
  { intent: 'changes', question: T('What changed since the last reading?') },
  { intent: 'protocol', question: T('Which positions are concentrated in one protocol?') },
  { intent: 'why', question: T('Why did my total value change?') },
]

/** A whole-word match that also works for words ending in an accent, where \b does not. */
const words = (alts: string) => new RegExp(`(?<![\\p{L}])(?:${alts})(?![\\p{L}])`, 'iu')
const KEYWORDS: Array<[Intent, RegExp]> = [
  ['why', new RegExp(`${words('why|por ?qu[eé]|porque').source}.*${words('change|changed|mudou|mudan[cç]a|cambi[oó]|cambiado|varied|variou|vari[oó]').source}`, 'iu')],
  ['changes', words('changed|changes|change|mudou|mudan[cç]as?|cambi[oó]|cambios?|since the last|desde a [uú]ltima|desde la [uú]ltima|new assets?|novos? ativos?|nuevos? activos?')],
  ['staking', words('staking|staked|stake|delega\\p{L}*|apostad\\p{L}*|rewards?|recompensas?')],
  ['protocol', words('protocols?|protocolos?|concentrat\\p{L}*|concentrad\\p{L}*|validators?|validadores?|defi')],
  ['network', words('networks?|redes?|red|chains?|blockchains?')],
  ['assets', words('assets?|ativos?|activos?|biggest|maiores?|mayores?|largest|tokens?|top')],
]

/** The question's intent, or null when it is none of the ones that can be answered. Matching words only; it never guesses. */
export function detectIntent(question: string): Intent | null {
  for (const [intent, re] of KEYWORDS) if (re.test(question)) return intent
  return null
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

export function answerFor(intent: Intent, p: Portfolio, exposure: Exposure, report: ChangeReport, tr: Tr, lang: Lang): Answer {
  const m = moneyFor(lang)
  const name = (k: string) => networkByKey(k)?.name ?? k
  const label = (h: Holding) => `${h.symbol ?? tr('Unnamed token')} · ${name(h.networkKey)}`
  const basis = [tr('Reading of {time}: {wallets} addresses on {networks} networks.', { time: m.time(p.generatedAt), wallets: p.wallets, networks: p.networks }), tr('Amounts are read from the networks. Values are estimates in US dollars from DefiLlama prices.')]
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
    const sum = (k: string) => counted.filter((h) => h.positionKind === k).reduce((s, h) => s + (h.valueUsd ?? 0), 0)
    const delegated = sum('delegated')
    const undelegated = sum('undelegated')
    const pending = sum('pending-withdrawal')
    if (delegated + undelegated + pending === 0 && !p.holdings.some((h) => h.category === 'staking')) lines.push(tr('No staking or delegation was found for the addresses and networks read. Only HYPE (HyperCore), Sui and Cardano have a source for it.'))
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
