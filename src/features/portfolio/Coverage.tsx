import { T, useI18n } from '@/lib/i18n'
import { networkByKey } from '@/shared/networks'
import type { CoverageEntry, Portfolio, ReadState, SavedWallet } from './model'

const STATE_TEXT: Record<ReadState, string> = {
  ok: T('Read'),
  error: T('Failed'),
  limited: T('Partial list'),
  'known-list': T('Known tokens only'),
  unsupported: T('No source'),
  skipped: T('Not asked'),
}
const bad = (s: ReadState) => s === 'error'

/** What was and was not read, address by address and network by network. A failure is a failure, never an empty result. */
export function Coverage({ portfolio, wallets }: { portfolio: Portfolio; wallets: SavedWallet[] }) {
  const { t } = useI18n()
  const label = new Map(wallets.map((w) => [w.id, w.label]))
  const { failed, limited } = portfolio.coverage
  return (
    <details className="glass rounded-2xl p-4">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold" style={{ color: 'var(--ink)' }}>
        {t('Coverage of the reading')}
        <span className="text-xs font-medium" style={{ color: failed > 0 ? 'var(--danger)' : 'var(--ink-2)' }}>
          {failed > 0 ? t('Readings that failed: {n}. The total may be missing assets.', { n: failed }) : limited > 0 ? t('Complete. Partial token lists: {n}.', { n: limited }) : t('Every reading answered.')}
        </span>
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-left text-xs" style={{ color: 'var(--ink-2)' }}>
          <thead>
            <tr style={{ color: 'var(--subtle)' }}>
              <th className="py-1 pr-3 font-semibold">{t('Address')}</th>
              <th className="py-1 pr-3 font-semibold">{t('Network')}</th>
              <th className="py-1 pr-3 font-semibold">{t('Balance')}</th>
              <th className="py-1 pr-3 font-semibold">{t('Tokens')}</th>
              <th className="py-1 font-semibold">{t('Staking')}</th>
            </tr>
          </thead>
          <tbody>
            {portfolio.coverage.entries.map((c: CoverageEntry) => (
              <tr key={`${c.walletId}${c.networkKey}`} className="border-t" style={{ borderColor: 'var(--border)' }}>
                <td className="py-1.5 pr-3">{label.get(c.walletId)}</td>
                <td className="py-1.5 pr-3">{networkByKey(c.networkKey)?.name}</td>
                {[c.balance, c.tokens, c.positions].map((s, i) => <td key={i} className="py-1.5 pr-3" style={{ color: bad(s) ? 'var(--danger)' : undefined, fontWeight: bad(s) ? 600 : undefined }}>{t(STATE_TEXT[s])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs" style={{ color: 'var(--subtle)' }}>{t('Prices come from DefiLlama (an estimate, not a quote you can trade at). Test networks and tokens without a trusted price are listed without a value and are not in the total.')}</p>
    </details>
  )
}
