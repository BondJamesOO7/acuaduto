import type { RuleRef } from './types.js'

/**
 * Every rule of the engine and its version. A finding names its rule, so a conclusion can always be traced to the code that
 * reached it. Bump a version when a rule's behaviour changes.
 */
export const RULES = {
  classification: { id: 'classification.activity', version: 1 },
  multiEvent: { id: 'fact.multi-event-transaction', version: 1 },
  valueWithCall: { id: 'hypothesis.value-moved-with-named-call', version: 1 },
  approvalThenOperation: { id: 'session.approval-then-operation', version: 1 },
  sequentialOperation: { id: 'session.sequential-same-operation', version: 1 },
  successiveContract: { id: 'session.successive-contract-interactions', version: 1 },
  sequentialTransfers: { id: 'session.sequential-transfers-same-counterparty', version: 1 },
  summary: { id: 'fact.activity-summary', version: 1 },
  insufficientHistory: { id: 'fact.insufficient-history', version: 1 },
  repeatedContract: { id: 'pattern.repeated-contract-interaction', version: 1 },
  recurringSequence: { id: 'pattern.recurring-sequence', version: 1 },
  concentration: { id: 'pattern.activity-concentration', version: 1 },
  behaviorChange: { id: 'pattern.behavior-change', version: 1 },
  burst: { id: 'anomaly.activity-burst', version: 1 },
  outsizedValue: { id: 'anomaly.outsized-native-value', version: 1 },
  failureCluster: { id: 'anomaly.failure-cluster', version: 1 },
} as const satisfies Record<string, RuleRef>

export const ALL_RULES: RuleRef[] = Object.values(RULES)

/**
 * The thresholds. They are explicit so that a result can be explained and a test can pin them. None of them is learned or
 * adjusted from data.
 */
export const LIMITS = {
  /** Wallet-started transactions needed before any pattern is evaluated. */
  minLimited: 10,
  /** Needed before concentration, behaviour change and anomalies are evaluated. */
  minAdequate: 30,
  /** Share of the wallet's transactions that must carry a timestamp. */
  minTimestampedShare: 0.9,
  /** Two operations are only considered for one session when the gap between neighbours is at most this. Time alone never links them. */
  sessionMaxGapMs: 30 * 60_000,
  /** An approval is only linked to a later operation made within this time limit. */
  approvalWindowMs: 60 * 60_000,
  sessionMinMembers: 2,
  successiveMinMembers: 3,
  sequentialTransfersMinMembers: 3,
  repeatedContractMin: 3,
  recurringSequenceMin: 3,
  concentrationMinSpanDays: 3,
  concentrationShare: 0.5,
  behaviorMinPerHalf: 10,
  /** Change in the share of failed transactions between the older and the newer half. */
  behaviorFailureDelta: 0.3,
  burstMin: 5,
  burstFactor: 3,
  outsizedFactor: 10n,
  outsizedMinSamples: 10,
  failureClusterMin: 5,
  failureClusterShare: 0.5,
  failureOverallMax: 0.2,
} as const

export const ANOMALY_DISCLAIMER = 'Unusual relative to the loaded history only. It does not indicate fraud, an attack or malicious behaviour.'
export const APPROVAL_NOTE = 'An approval grants a permission. It does not move assets by itself.'
export const CONTRACT_NOTE = 'Meridian does not read or verify contracts: a method name is only what the indexer decoded.'
