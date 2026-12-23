import { useI18n, T } from '@/lib/i18n'
import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { pairKey, type ReadsMap } from './reads'

const LABEL = { bandwidth: T('Bandwidth'), energy: T('Energy') } as const

/** Network resources of an account that are not money (TRON bandwidth and energy), as the network reports them: used against the limit. */
export function Resources({ reads, walletId, networks }: { reads: ReadsMap; walletId: string; networks: string[] }) {
  const { t, lang } = useI18n()
  const formatNumber = (n: number) => new Intl.NumberFormat(lang).format(n)
  const rows = networks.flatMap((k) => {
    const list = reads[pairKey(walletId, k)]?.positions.data?.resources ?? []
    return list.map((r) => ({ k, ...r }))
  })
  if (rows.length === 0) return null
  return (
    <Card>
      <h2 className="display text-lg font-semibold" style={{ color: 'var(--ink)' }}>{t('Network resources')}</h2>
      <p className="mt-1 text-xs" style={{ color: 'var(--subtle)' }}>{t('These are allowances the network gives the account to make transactions. They are not funds and are not in the total.')}</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {rows.map((r) => (
          <li key={`${r.k}-${r.id}`} className="rounded-xl p-3 text-sm" style={{ background: 'var(--inner-bg)', color: 'var(--ink)' }}>
            <span className="font-semibold">{t(LABEL[r.id])}</span>
            <span className="ml-2 tabular-nums" style={{ color: 'var(--ink-2)' }}>{t('{used} used of {limit}', { used: formatNumber(r.used), limit: formatNumber(r.limit) })}</span>
            <span className="ml-2 text-xs" style={{ color: 'var(--subtle)' }}>{networkByKey(r.k)?.name}</span>
          </li>
        ))}
      </ul>
    </Card>
  )
}
