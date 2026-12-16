import { useFormatters } from './format'
import { SectionProblem } from './parts'
import type { NativeBalance, Section } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { T } from '@/lib/i18n'

/** The native ETH balance, exact to six decimals (cut, never rounded up). The full value is in the tooltip. */
export function BalanceCard({ section }: { section: Section<NativeBalance> }) {
  const f = useFormatters()
  return (
    <Card title={f.t('Native balance')}>
      {section.status === 'error' ? (
        <SectionProblem error={section.error} />
      ) : (
        <p className="display text-3xl font-semibold tabular-nums" style={{ color: 'var(--ink)' }} title={`${section.data.formatted} ETH`}>
          {f.amount(section.data.raw, 18, 6)} <span className="text-lg" style={{ color: 'var(--muted)' }}>ETH</span>
        </p>
      )}
    </Card>
  )
}

export const SOURCE_LABELS = { rpc: T('RPC'), blockscout: T('Blockscout') } as const
