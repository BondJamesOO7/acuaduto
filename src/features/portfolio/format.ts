import { localeTag, useI18n, type Lang } from '@/lib/i18n'
import { formatAmount } from '@/shared/units'
import type { Holding } from './model'

export function moneyFor(lang: Lang) {
  const locale = localeTag(lang)
  const full = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
  const whole = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
  const compact = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
  const small = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumSignificantDigits: 4 })
  return {
    usd: (n: number): string => (Math.abs(n) >= 1000 ? whole.format(n) : full.format(n)),
    usdCompact: (n: number): string => compact.format(n),
    /** A unit price, with enough digits for small prices. */
    price: (n: number): string => (n >= 1 ? full.format(n) : small.format(n)),
    pct: (share: number): string => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: share < 0.1 ? 1 : 0 }).format(share),
    time: (iso: string): string => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)),
    day: (iso: string): string => new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso)),
    amount: (h: Pick<Holding, 'raw' | 'decimals'>, maxFraction = 6): string => (h.decimals === null ? h.raw : formatAmount(h.raw, h.decimals, { locale, maxFraction })),
    quantity: (n: number): string => new Intl.NumberFormat(locale, { maximumFractionDigits: n >= 100 ? 2 : 6 }).format(n),
  }
}
export const useMoney = () => {
  const { lang, t } = useI18n()
  return { t, lang, ...moneyFor(lang) }
}
export const shortAddress = (a: string): string => (a.length > 18 ? `${a.slice(0, 8)}…${a.slice(-6)}` : a)
