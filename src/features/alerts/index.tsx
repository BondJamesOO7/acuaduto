import { useT } from '@/lib/i18n'
import { ComingSoon } from '@/ui/ComingSoon'

export function Alerts() {
  const t = useT()
  return (
    <ComingSoon
      title={t('Smart alerts')}
      description={t('Be told when something that matters to you happens.')}
      planned={[t('Balance and transfer alerts for followed wallets'), t('Contract activity and price moves'), t('Alerts explained in plain language')]}
    />
  )
}
