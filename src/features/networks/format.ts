import { localeTag, type Lang } from '@/lib/i18n'
import type { Metric, MetricPeriod } from '@/shared/networkStats'

export interface Shown {
  /** The number as it is written, in the reader's language. */
  value: string
  /** A short unit that needs no translation, or null. */
  unit: string | null
}

const num = (lang: Lang, n: number, max = 2) => new Intl.NumberFormat(localeTag(lang), { maximumFractionDigits: max }).format(n)

/** How a value is written. Exact integers keep every digit that fits; money is written compactly and always in US dollars. */
export function formatValue(id: Metric['id'], value: string, lang: Lang): Shown {
  const n = Number(value)
  if (!Number.isFinite(n)) return { value, unit: null }
  switch (id) {
    case 'tx-throughput':
      return { value: num(lang, n, n < 10 ? 2 : 1), unit: 'tx/s' }
    case 'tx-per-block':
      return { value: num(lang, n, 1), unit: 'tx' }
    case 'block-time':
      return n >= 1000 ? { value: num(lang, n / 1000, 1), unit: 's' } : { value: num(lang, n, 0), unit: 'ms' }
    case 'gas-price': {
      const gwei = n / 1e9
      return { value: num(lang, gwei, gwei < 0.01 ? 5 : gwei < 1 ? 3 : 2), unit: 'gwei' }
    }
    case 'utilization':
      return { value: num(lang, n, 1), unit: '%' }
    case 'tvl':
    case 'dex-volume-24h':
      return { value: new Intl.NumberFormat(localeTag(lang), { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 }).format(n), unit: null }
    default:
      return { value: num(lang, n, 0), unit: null }
  }
}

export function formatDuration(seconds: number): string {
  if (seconds < 120) return `${Math.round(seconds)} s`
  if (seconds < 7200) return `${Math.round(seconds / 60)} min`
  return `${Math.round(seconds / 3600)} h`
}

/** Which kind of period text a metric needs; the words are chosen by the screen. */
export function periodKind(p: MetricPeriod): 'window' | 'day' | 'epoch' | 'since-genesis' | 'point' {
  return p.kind
}
