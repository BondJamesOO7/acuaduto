import { Hourglass } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { Card } from './Card'

/** The state of a module whose screen is not built yet: what it will do, and that it is not available. */
export function ComingSoon({ title, description, planned }: { title: string; description: string; planned: string[] }) {
  const t = useT()
  return (
    <Card title={title} description={description}>
      <ul className="space-y-2 text-sm" style={{ color: 'var(--ink-2)' }}>
        {planned.map((item) => (
          <li key={item} className="glass-inner rounded-xl px-3 py-2">
            {item}
          </li>
        ))}
      </ul>
      <p className="mt-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--subtle)' }}>
        <Hourglass className="size-3.5" aria-hidden="true" /> {t('Not built yet')}
      </p>
    </Card>
  )
}
