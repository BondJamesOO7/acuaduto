import { Link } from '@/app/router'
import { BRAND } from '@/config/brand'
import { useI18n } from '@/lib/i18n'
import { Card } from '@/ui/Card'
import { LanguageSwitcher } from '@/ui/LanguageSwitcher'
import { ROADMAP } from './texts'

/** What the product does today and what it may do later. A possibility here is not a promise or a date. */
export function Roadmap() {
  const { lang } = useI18n()
  const text = ROADMAP[lang]
  const list = (items: string[], mark: string) => (
    <ul className="space-y-2 text-sm" style={{ color: 'var(--ink-2)' }}>
      {items.map((item) => <li key={item} className="flex gap-2"><span aria-hidden="true">{mark}</span>{item}</li>)}
    </ul>
  )
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        <Link to="/" className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>{text.back}</Link>
        <LanguageSwitcher />
      </header>
      <h1 className="display text-3xl font-semibold" style={{ color: 'var(--ink)' }}>{BRAND.name} · {text.title}</h1>
      <Card title={text.done}>{list(text.doneItems, '✅')}</Card>
      <Card title={text.next}>{list(text.nextItems, '○')}</Card>
    </div>
  )
}
