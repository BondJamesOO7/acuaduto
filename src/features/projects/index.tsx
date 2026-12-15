import { useT } from '@/lib/i18n'
import { ComingSoon } from '@/ui/ComingSoon'

export function Projects() {
  const t = useT()
  return (
    <ComingSoon
      title={t('Projects')}
      description={t('Organize your activities, wallets and notes by project or team.')}
      planned={[t('Group wallets, links and notes in a project'), t('Share a project with a team'), t('A history of what changed')]}
    />
  )
}
