import { EpistemicBadge } from '@/features/intelligence/ui'
import { formattersFor } from '@/features/wallets/format'
import { T, useI18n } from '@/lib/i18n'
import { shortAddress } from '@/shared/address'
import type { SuiBalanceChange, SuiReadingCode, SuiView } from '@/shared/sui'

const TITLE: Record<SuiReadingCode, string> = {
  system: T('Network system transaction'),
  'gas-only': T('Only the network fee changed this balance'),
  'no-balance-change': T('No balance change for this address'),
  'sent-assets': T('Assets left this address'),
  'received-assets': T('Assets arrived at this address'),
  'possible-exchange': T('Possibly an exchange: one coin fell and another rose'),
  'contract-call': T('Called contract functions'),
  'object-transfer': T('Includes a command that transfers objects'),
  affected: T('Appears in the effects; this address did not send it'),
  failed: T('The transaction failed'),
}

const ROLE = { sender: T('Sent by this address'), affected: T('Sent by another address; this address is affected'), system: T('Created by the network, not sent by an address') } as const

function Amount({ change }: { change: SuiBalanceChange }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const negative = change.amount.startsWith('-')
  const abs = negative ? change.amount.slice(1) : change.amount
  const text = change.decimals === null ? `${abs} ${t('(raw units)')}` : f.amount(abs, change.decimals, 6)
  return (
    <span className="tabular-nums">
      {negative ? '−' : '+'}{text} {change.symbol ?? shortAddress(change.coinType.split('::')[0] ?? '')}
      {change.isGas ? ` · ${t('network fee')}` : ''}
    </span>
  )
}

/** What a Sui transaction shows about the address, with the fields each reading rests on. Names are shown as reported. */
export function SuiReading({ view }: { view: SuiView }) {
  const { t, lang } = useI18n()
  const f = formattersFor(lang)
  const net = view.gas ? BigInt(view.gas.net) : null
  return (
    <div className="mt-2 space-y-2 border-t pt-2 text-xs" style={{ borderColor: 'var(--surface-strong)', color: 'var(--muted)' }}>
      {view.readings.length > 0 && (
        <ul className="flex flex-wrap gap-x-3 gap-y-1">
          {view.readings.map((r) => (
            <li key={r.code} className="flex items-center gap-1.5">
              <EpistemicBadge epistemic={r.epistemic} />
              <span style={{ color: 'var(--ink-2)' }}>{t(TITLE[r.code])}{r.code === 'contract-call' ? ` (${view.calls.length}${view.incomplete ? '+' : ''})` : ''}</span>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="inline-flex min-h-9 cursor-pointer items-center font-semibold" style={{ color: 'var(--accent)' }}>{t('What the records show')}</summary>
        <div className="mt-1 space-y-2">
          <p>{t(ROLE[view.role])}.</p>
          {view.balanceChanges.length > 0 && (
            <div>
              <p className="font-semibold" style={{ color: 'var(--ink-2)' }}>{t('Balance changes of this address')}</p>
              <ul className="space-y-0.5">{view.balanceChanges.map((c) => <li key={c.coinType} title={c.coinType}><Amount change={c} /></li>)}</ul>
              <p style={{ color: 'var(--subtle)' }}>{t('Coin symbols are chosen by whoever created the coin. They are not verified.')}</p>
            </div>
          )}
          {view.gas && net !== null && (
            <p>{t('Network fee')}: <span className="tabular-nums">{net < 0n ? `${t('refund of')} ${f.amount((-net).toString(), 9, 6)}` : f.amount(net.toString(), 9, 6)} SUI</span></p>
          )}
          {view.calls.length > 0 && (
            <div>
              <p className="font-semibold" style={{ color: 'var(--ink-2)' }}>{t('Functions called')}</p>
              <ul className="space-y-0.5">{view.calls.map((c, i) => <li key={`${c.package}${c.module}${c.function}${i}`} className="mono break-all" title={c.package}>{shortAddress(c.package)}::{c.module}::{c.function}</li>)}</ul>
              <p style={{ color: 'var(--subtle)' }}>{t('Names are chosen by whoever published the package. They do not say what protocol it is.')}</p>
            </div>
          )}
          {view.failure && (
            <p style={{ color: 'var(--danger)' }}>
              {t('Failed')}{view.failure.abortCode ? `: ${t('abort code')} ${view.failure.abortCode}` : ''}
              {view.failure.location ? ` ${t('in')} ${view.failure.location.split('::').slice(-2).join('::')}` : ''}. {t('The records do not say why.')}
            </p>
          )}
          {view.incomplete && <p style={{ color: 'var(--subtle)' }}>{t('The service cut some lists of this transaction. Readings that need them are left out.')}</p>}
        </div>
      </details>
    </div>
  )
}
