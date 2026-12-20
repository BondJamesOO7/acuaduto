import { navigate } from '@/app/router'
import { NETWORK_LOGOS } from '@/features/network/logos'
import { PlanetSystem, type PlanetItem } from '@/features/planets/PlanetSystem'
import { networkByKey } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { useMoney } from './format'
import type { Portfolio, SavedWallet } from './model'

/** Where the value sits: one planet per network read, sized by its share of the priced value. Opening a planet opens that network's page. */
export function Distribution({ portfolio, wallets }: { portfolio: Portfolio; wallets: SavedWallet[] }) {
  const { t, usdCompact, pct } = useMoney()
  const followed = [...new Set(wallets.flatMap((w) => w.networks))]
  const by = new Map(portfolio.byNetwork.map((n) => [n.networkKey, n]))
  const items: PlanetItem[] = followed.flatMap((k) => {
    const net = networkByKey(k)
    if (!net) return []
    const n = by.get(k)
    const test = net.environment === 'testnet'
    const noValue = !test && (!n || n.valueUsd <= 0)
    return [{
      key: k,
      name: net.name,
      logo: NETWORK_LOGOS[k] ?? '',
      color: net.color,
      share: test || noValue ? 0 : (n?.share ?? 0),
      valueLabel: test ? null : n && n.valueUsd > 0 ? usdCompact(n.valueUsd) : t('no priced value'),
      shareLabel: test || noValue ? null : pct(n?.share ?? 0),
      testnet: test,
      note: n && n.unpriced > 0 ? t('Assets without a price: {n}', { n: n.unpriced }) : null,
    }]
  })
  return (
    <Card title={t('Where the value is')} description={t('Each planet is a network where your addresses were read. Its size follows its share of the priced value. Select one to open that network.')}>
      <PlanetSystem items={items} label={t('Networks around the Web3 sun, sized by your value on each')} onOpen={(k) => navigate(`/networks/${k}`)} />
    </Card>
  )
}
