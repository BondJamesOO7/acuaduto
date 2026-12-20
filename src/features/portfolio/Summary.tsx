import { RefreshCw } from 'lucide-react'
import { useMoney } from './format'
import type { Portfolio } from './model'

/** The total and the facts that qualify it: when it was read, how complete it is, what it covers. */
export function Summary({ portfolio, refreshing, onRefresh, filtered }: { portfolio: Portfolio; refreshing: boolean; onRefresh: () => void; filtered: boolean }) {
  const { t, usd, time } = useMoney()
  const { failed, limited } = portfolio.coverage
  const tone = failed > 0 ? 'var(--danger)' : limited > 0 ? 'var(--accent)' : 'var(--success)'
  return (
    <header className="glass rounded-3xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--subtle)' }}>{filtered ? t('Estimated value of the selected address') : t('Estimated total value')}</p>
          <p className="display text-4xl font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{usd(portfolio.totalUsd)}</p>
          <p className="mt-1 max-w-xl text-xs" style={{ color: 'var(--muted)' }}>
            {t('An estimate in US dollars of the assets that have a trusted price. It is only the addresses you follow, on the networks read, and it is not the value of any network.')}
          </p>
        </div>
        <button type="button" onClick={onRefresh} disabled={refreshing} className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60">
          <RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" /> {refreshing ? t('Reading...') : t('Read again')}
        </button>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Addresses')}</dt><dd className="font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{portfolio.wallets}</dd></div>
        <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Networks')}</dt><dd className="font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{portfolio.networks}</dd></div>
        <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Liquid / staked')}</dt><dd className="font-semibold tabular-nums" style={{ color: 'var(--ink)' }}>{usd(portfolio.byCategory.liquid)} / {usd(portfolio.byCategory.staking)}</dd></div>
        <div><dt className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Last reading')}</dt><dd className="font-semibold" style={{ color: 'var(--ink)' }}>{time(portfolio.generatedAt)}</dd></div>
      </dl>
      {portfolio.oldestAt && Date.parse(portfolio.generatedAt) - Date.parse(portfolio.oldestAt) > 15 * 60_000 && (
        <p className="mt-2 text-xs" style={{ color: 'var(--danger)' }}>{t('Some of this data is older: the oldest reading in the total is from {time}.', { time: time(portfolio.oldestAt) })}</p>
      )}
      <p className="mt-3 flex items-center gap-2 text-sm" style={{ color: 'var(--ink-2)' }}>
        <span aria-hidden="true" className="size-2 rounded-full" style={{ background: tone }} />
        {failed > 0 ? t('Readings that failed: {n}. The total may be missing assets.', { n: failed }) : limited > 0 ? t('Every reading answered. Some token lists are partial.') : t('Every reading answered.')}
        {portfolio.unpricedCount > 0 ? ` ${t('Assets without a trusted price, left out of the total: {n}.', { n: portfolio.unpricedCount })}` : ''}
      </p>
    </header>
  )
}
