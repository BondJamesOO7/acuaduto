import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import type { Exposure as ExposureData } from './engine'
import { useMoney } from './format'
import type { Portfolio } from './model'

function Bar({ label, share, value, color }: { label: string; share: number; value: string; color?: string }) {
  const { pct } = useMoney()
  return (
    <li>
      <div className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate" style={{ color: 'var(--ink)' }}>{label}</span><span className="tabular-nums" style={{ color: 'var(--ink-2)' }}>{pct(share)} · {value}</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ background: 'var(--surface-strong)' }} aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${Math.max(1, share * 100)}%`, background: color ?? 'var(--accent)' }} /></div>
    </li>
  )
}

/** How concentrated the money is, by network, by asset and by kind of asset, and what this view cannot see. */
export function Exposure({ portfolio, exposure }: { portfolio: Portfolio; exposure: ExposureData }) {
  const { t, usd, pct } = useMoney()
  if (portfolio.totalUsd <= 0) return null
  const top = exposure.byFamily[0]
  const familyName = (f: string) => (f.includes(':') ? t('A single token on {network}', { network: networkByKey(f.split(':')[0] ?? '')?.name ?? '' }) : f === 'USD stablecoins' ? t('Dollar stablecoins') : f)
  const cls = exposure.byClass
  return (
    <Card title={t('Concentration and exposure')} description={t('Shares of the priced value. Direct exposure only: what sits inside DeFi protocols is not read, so exposure through them is not shown.')}>
      <div className="grid gap-5 lg:grid-cols-2">
        <section>
          <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('By network')}</h3>
          <ul className="space-y-2">{portfolio.byNetwork.filter((n) => n.valueUsd > 0).slice(0, 6).map((n) => <Bar key={n.networkKey} label={networkByKey(n.networkKey)?.name ?? n.networkKey} share={n.share} value={usd(n.valueUsd)} color={networkByKey(n.networkKey)?.color} />)}</ul>
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('By asset')}</h3>
          <ul className="space-y-2">{exposure.byFamily.slice(0, 6).map((f) => <Bar key={f.family} label={familyName(f.family)} share={f.share} value={usd(f.valueUsd)} />)}</ul>
        </section>
        <section className="lg:col-span-2">
          <h3 className="mb-2 text-sm font-semibold" style={{ color: 'var(--ink)' }}>{t('By kind')}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            <Bar label={t('Known stablecoins')} share={cls.stablecoin.share} value={usd(cls.stablecoin.valueUsd)} />
            <Bar label={t('Native assets and their wrapped form')} share={cls.native.share + cls['wrapped-native'].share} value={usd(cls.native.valueUsd + cls['wrapped-native'].valueUsd)} />
            <Bar label={t('Staked or waiting to be withdrawn')} share={cls['staking-locked'].share} value={usd(cls['staking-locked'].valueUsd)} />
            <Bar label={t('Other tokens, not classified')} share={cls.other.share} value={usd(cls.other.valueUsd)} />
          </ul>
        </section>
      </div>
      <ul className="mt-4 list-disc space-y-1 pl-5 text-xs" style={{ color: 'var(--muted)' }}>
        {top && top.share >= 0.5 && <li>{t('{share} of the priced value depends on one asset family: {asset}.', { share: pct(top.share), asset: familyName(top.family) })}</li>}
        {exposure.topNetworkShare >= 0.5 && <li>{t('{share} of the priced value sits on one network.', { share: pct(exposure.topNetworkShare) })}</li>}
        <li>{t('A stablecoin is told by its known contract and aims to track a currency. That does not make it safe.')}</li>
        <li>{t('Governance tokens cannot be told apart from other tokens with free data, so they are not classified.')}</li>
      </ul>
    </Card>
  )
}
