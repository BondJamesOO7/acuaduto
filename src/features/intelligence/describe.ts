import { T } from '@/lib/i18n'
import type { AlertKind, FindingView } from '@/shared/intelligence/product/types'
import type { AttributeValueLike } from './types'
import { TYPE_LABELS } from '@/features/wallets/format'
import type { ActivityType } from '@/shared/interpret'

/**
 * The words of the intelligence screens. The server sends stable codes (`type`, `attributes`) and English developer text; the
 * screens write their own sentences from the codes so they read well in every language, and fall back to the server's English
 * text for a code they do not know. Nothing here changes what a finding says: it only says it in the reader's language.
 */
export type Tr = (text: string, vars?: Record<string, string | number>) => string

export const EPISTEMIC_LABEL = { fact: T('Fact'), interpretation: T('Interpretation'), hypothesis: T('Hypothesis') } as const
export const EPISTEMIC_HELP = {
  fact: T('Read directly from the records.'),
  interpretation: T('A conclusion from a named rule. It can be wrong, and it says how sure it is.'),
  hypothesis: T('A possibility. No record confirms it.'),
} as const
export const LEVEL_LABEL = { high: T('High'), medium: T('Medium'), low: T('Low') } as const
export const CONTEXT_LABEL = T('Context')
export const CONTEXT_HELP = T('Volume or timing, shown for context. It is not a finding about the wallet.')
export const STATE_LABEL = { 'first-analysis': T('First analysis'), new: T('New'), known: T('Already known'), resolved: T('No longer found') } as const
export const KIND_LABEL: Record<string, string> = {
  pattern: T('Pattern'),
  relation: T('Relation shown by the records'),
  sequence: T('Possible sequence'),
  change: T('Change'),
  'unusual-activity': T('Unusual activity'),
  'change-in-behavior': T('Change in behavior'),
  'change-in-frequency': T('Change in frequency'),
}
export const WHY_IT_MATTERS: Record<AlertKind, string> = {
  'unusual-activity': T('It differs from the rest of the loaded history. That is all it says: it is not a sign that anything is wrong.'),
  'change-in-behavior': T('The wallet is doing something different from earlier in the loaded history. The records do not say why.'),
  'change-in-frequency': T('Activity gathered in a short period instead of being spread out. The records do not say why.'),
}

const TITLES: Record<string, string> = {
  'activity-summary': T('Loaded activity'),
  'insufficient-history': T('Not enough history'),
  'multi-event-transaction': T('One transaction, several events'),
  'value-moved-with-named-call': T('Value moved together with a named call'),
  'approval-then-operation': T('Approval followed by a call to the same contract'),
  'sequential-same-operation': T('Possible sequence of the same operation'),
  'successive-contract-interactions': T('Possible run of calls to one contract'),
  'sequential-transfers-same-recipient': T('Possible run of transfers to one recipient'),
  'repeated-contract-interaction': T('Contract called repeatedly'),
  'recurring-sequence': T('Recurring order of operations'),
  'activity-concentration': T('Activity concentrated on one day'),
  'behavior-change': T('Change in behavior'),
  'activity-burst': T('Burst of activity'),
  'outsized-native-value': T('Unusually large native value'),
  'failure-cluster': T('Cluster of failed transactions'),
}

export function findingTitle(type: string, t: Tr): string {
  const known = TITLES[type] ?? TYPE_LABELS[type as ActivityType]
  return known ? t(known) : type
}

type Attrs = Record<string, AttributeValueLike>
const s = (v: AttributeValueLike | undefined): string => (v === null || v === undefined ? '' : String(v))

/** One sentence about a finding, in the reader's language, from its codes. Falls back to the server's English text. */
export function findingSummary(f: Pick<FindingView, 'type' | 'description' | 'attributes'>, t: Tr): string {
  const a: Attrs = f.attributes
  switch (f.type) {
    case 'activity-summary':
      return t('{transactions} transactions and {events} events are loaded; {walletTransactions} of the transactions were started by the wallet.', { transactions: s(a.transactions), events: s(a.events), walletTransactions: s(a.walletTransactions) })
    case 'insufficient-history':
      return t('There is not enough loaded history to look for patterns, changes or unusual activity.')
    case 'multi-event-transaction':
      return t('One transaction emitted {events} transfer events. They are separate events of one transaction.', { events: s(a.events) })
    case 'value-moved-with-named-call':
      return t('Assets left the wallet in the same transaction as a call to "{method}". They may be its stake or seed; no record confirms it.', { method: s(a.method) })
    case 'approval-then-operation':
      return a.tokenMoved === true
        ? t('An approval to a spender, followed by a call to that same contract. The approved token left the wallet in the call.')
        : t('An approval to a spender, followed by a call to that same contract.')
    case 'sequential-same-operation':
      return t('{operations} calls to "{method}" on the same contract in a row, each within 30 minutes of the previous one. They may belong to one activity; the records do not show that they are related.', { operations: s(a.operations), method: s(a.method) })
    case 'successive-contract-interactions':
      return t('{transactions} transactions to the same contract in a row, each within 30 minutes of the previous one. They may belong to one activity; the records do not show that they are related.', { transactions: s(a.transactions) })
    case 'sequential-transfers-same-recipient':
      return t('{transfers} outgoing transfers to the same recipient in a row, each within 30 minutes of the previous one. They may be parts of one operation; the records do not show that.', { transfers: s(a.transfers) })
    case 'repeated-contract-interaction':
      return t('The wallet called the same contract {calls} times in the loaded history.', { calls: s(a.calls) })
    case 'recurring-sequence':
      return t('The method "{first}" was followed by "{then}" {occurrences} times in the wallet\'s own transactions.', { first: s(a.first), then: s(a.then), occurrences: s(a.occurrences) })
    case 'activity-concentration':
      return t('{transactions} of {total} loaded transactions fall on {day} (UTC), within a history of {spanDays} days. Timing alone is context, not a finding about the wallet.', { transactions: s(a.transactions), total: s(a.total), day: s(a.day), spanDays: s(a.spanDays) })
    case 'behavior-change':
      return a.kind === 'failure-rate-shift'
        ? t('The share of failed transactions went from {older}% to {newer}% between the older and the newer half of the loaded history.', { older: s(a.olderFailedPercent), newer: s(a.newerFailedPercent) })
        : t('A contract absent from the older half of the loaded history accounts for most of the newer half.')
    case 'activity-burst':
      return t('{transactions} transactions in one hour ({hour}:00 UTC), against a typical active hour of {typical}. Volume alone is context, not a finding about the wallet.', { transactions: s(a.transactions), hour: s(a.hour), typical: s(a.typicalPerActiveHour) })
    case 'outsized-native-value':
      return t('This transaction carries a native value more than ten times the typical value of the wallet\'s own transactions.')
    case 'failure-cluster':
      return t('{failed} of {transactions} transactions in one hour ({hour}:00 UTC) failed, while few fail in the rest of the loaded history.', { failed: s(a.failed), transactions: s(a.transactions), hour: s(a.hour) })
    default:
      return TYPE_LABELS[f.type as ActivityType] ? t(TYPE_LABELS[f.type as ActivityType]) : f.description
  }
}

/** The entity id of an activity row: an event for a transfer, a transaction otherwise. `caip2` is the network of the analysis. */
export function recordIdOf(item: { hash: string; logIndex: number | null }, caip2: string): string {
  return item.logIndex === null ? `tx:${caip2}:${item.hash}` : `event:${caip2}:${item.hash}:${item.logIndex}`
}
export function transactionIdOf(item: { hash: string }, caip2: string): string {
  return `tx:${caip2}:${item.hash}`
}
