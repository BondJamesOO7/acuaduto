import { T } from '@/lib/i18n'
import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { assetLink, POSITION_TEXT } from './Assets'
import { Link } from '@/app/router'
import { useMoney } from './format'
import type { Holding, Portfolio } from './model'

const WHAT = {
  delegated: T('Locked in a delegation: it earns rewards and leaves only after an unstaking step.'),
  undelegated: T('Inside the staking account but not delegated to any validator.'),
  'pending-withdrawal': T('Leaving the staking account. The source gives the total, not the release dates.'),
  rewards: T('Already credited to the staking balance, so it is shown here and not added again.'),
} as const

/** Staking and delegation, in their own category, with what each amount is doing, and the DeFi categories that have no source yet. */
export function Positions({ portfolio }: { portfolio: Portfolio }) {
  const { t, usd, amount, time } = useMoney()
  const lines = portfolio.holdings.filter((h) => h.category === 'staking')
  const groups = ['delegated', 'undelegated', 'pending-withdrawal', 'rewards']
  return (
    <Card title={t('Staking and DeFi positions')} description={t('Staked money lives where the network keeps it, not in the balance of the address. Each amount is told apart: delegated, not delegated, waiting to be withdrawn and rewards.')}>
      {lines.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No staking or delegation was found for the addresses and networks read. Only HYPE (HyperCore), Sui, Cardano, TON, TRON and NEAR have a source for it.')}</p>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => {
            const here = lines.filter((h: Holding) => h.positionKind === g)
            if (here.length === 0) return null
            return (
              <section key={g}>
                <h3 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t(POSITION_TEXT[g] ?? '')}</h3>
                <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t(WHAT[g as keyof typeof WHAT])}</p>
                <ul className="mt-1 space-y-1">
                  {here.map((h) => (
                    <li key={h.key} className="text-sm">
                      <Link to={assetLink(h.key)} className="flex flex-wrap justify-between gap-x-3 rounded-lg" aria-label={t('Details of {asset}', { asset: `${h.symbol} ${networkByKey(h.networkKey)?.name ?? ''}` })}>
                        <span style={{ color: 'var(--ink)' }}>{networkByKey(h.networkKey)?.name}{h.layer === 'hypercore' ? ' · HyperCore' : ''}{h.details.validator ? ` · ${h.details.validator.slice(0, 8)}…` : ''}{h.details.pool ? ` · ${h.details.pool.slice(0, 10)}…` : ''}</span>
                        <span className="tabular-nums" style={{ color: 'var(--ink-2)' }}>{amount(h, 4)} {h.symbol}{h.valueUsd !== null ? ` · ${usd(h.valueUsd)}` : ''}</span>
                      </Link>
                      <span className="block text-xs" style={{ color: 'var(--subtle)' }}>
                        {h.details.lockedUntil ? `${Date.parse(h.details.lockedUntil) > Date.parse(portfolio.generatedAt) ? t('Locked until {time}', { time: time(h.details.lockedUntil) }) : t('The lock ended {time}', { time: time(h.details.lockedUntil) })}. ` : ''}
                        {h.details.count ? `${t('Withdrawals waiting: {n}', { n: h.details.count })}. ` : ''}
                        {h.details.periodDays ? `${t('Credited in the last {n} days', { n: h.details.periodDays })}. ` : ''}
                        {h.details.scope === 'stake-account' ? `${t('A Cardano stake account covers every address that shares its stake key, not only the one followed.')} ` : ''}
                        {!h.counted ? t('Not added to the total: the same funds are already in another line.') : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
        </div>
      )}
      <h3 className="mt-4 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('Lending, liquidity pools and other DeFi')}</h3>
      <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Not read. No free, reliable source of the positions of an address inside DeFi protocols was adopted, so nothing is shown and nothing is guessed. Funds in such protocols may be missing from the total.')}</p>
    </Card>
  )
}
