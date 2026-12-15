import { useT } from '@/lib/i18n'
import { ComingSoon } from '@/ui/ComingSoon'

export function Wallets() {
  const t = useT()
  return (
    <ComingSoon
      title={t('Wallets and protocols')}
      description={t('Intelligence about the wallets and protocols you follow.')}
      planned={[t('Follow any wallet, read only'), t('Plain language summaries of what a wallet or protocol does'), t('Risk and activity signals with their sources')]}
    />
  )
}
