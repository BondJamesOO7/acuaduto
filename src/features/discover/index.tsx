import { useT } from '@/lib/i18n'
import { ComingSoon } from '@/ui/ComingSoon'

export function Discover() {
  const t = useT()
  return (
    <ComingSoon
      title={t('Discover')}
      description={t('Opportunities and information that fit what you follow, starting with Base.')}
      planned={[t('A feed of new projects and programs'), t('Filters by chain, topic and risk'), t('Every item shows where it came from')]}
    />
  )
}
