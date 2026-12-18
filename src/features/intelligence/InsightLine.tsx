import { useI18n } from '@/lib/i18n'
import type { ActivityItem } from '@/shared/wallet'
import { recordIdOf, transactionIdOf } from './describe'
import type { ActivityInsights } from './insights'
import { EpistemicBadge, LevelBadge } from './ui'

const LINK = 'inline-flex min-h-9 items-center text-xs font-semibold underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

/**
 * Under a row of activity: what kind of statement Meridian's reading is (a fact, or an interpretation with its level), a way to
 * see why, and the possible sessions the record belongs to. The row itself, its numbers and its explorer link are not touched.
 */
export function InsightLine({ item, insights }: { item: ActivityItem; insights: ActivityInsights }) {
  const { t } = useI18n()
  const record = recordIdOf(item, insights.caip2)
  const reading = insights.readings[record]
  const sessions = insights.sessionsOf([record, transactionIdOf(item, insights.caip2)])
  if (!reading && sessions.length === 0) return null
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-12">
      {reading && (
        <>
          <EpistemicBadge epistemic={reading.epistemic} />
          <LevelBadge level={reading.level} />
          <button type="button" onClick={() => insights.onOpen(reading.finding)} className={LINK} style={{ color: 'var(--accent)' }}>
            {t('Why?')}
          </button>
        </>
      )}
      {sessions.map((s) => (
        <button key={s.id} type="button" onClick={() => insights.onOpen(s.id)} className={LINK} style={{ color: 'var(--accent)' }}>
          {t('Part of a possible session ({n} transactions)', { n: s.session?.members.length ?? 0 })}
        </button>
      ))}
    </div>
  )
}
