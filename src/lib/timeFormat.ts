import { localeTag, type Lang } from './i18n'

/**
 * Times are shown in UTC with the reader's local time next to it, always with the time zone name, for example
 * "Dec 10, 2026, 15:35 UTC (12:35 GMT-3)". UTC is the time the market rules use, local time is only a convenience.
 */

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** The local part: the clock time and the zone name, with the date when it is not the same day as in UTC. */
function localPart(unix: number, lang: Lang): string | null {
  const d = new Date(unix * 1000)
  if (d.getTimezoneOffset() === 0) return null
  const loc = localeTag(lang)
  const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).format(d)
  const sameDay = d.getDate() === d.getUTCDate() && d.getMonth() === d.getUTCMonth()
  if (sameDay) return time
  const day = new Intl.DateTimeFormat(loc, { month: 'short', day: 'numeric' }).format(d)
  return `${time}, ${day}`
}

/** "Dec 10, 2026, 15:35 UTC (12:35 GMT-3)". Pass withDate=false for "15:35 UTC (12:35 GMT-3)". */
export function formatUtcLocal(unix: number, lang: Lang, withDate = true): string {
  const d = new Date(unix * 1000)
  const loc = localeTag(lang)
  const utc = withDate
    ? new Intl.DateTimeFormat(loc, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' }).format(d)
    : `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
  const local = localPart(unix, lang)
  return `${utc} UTC${local ? ` (${local})` : ''}`
}

/**
 * Adds the local time after every "HH:MM UTC" in a text (a market title, for example). The text has only clock times,
 * so the dates come from the anchor: the first time is at the anchor (the result time) and every later one is earlier.
 */
export function localizeUtcTimes(text: string, anchorUnix: number, lang: Lang): string {
  let previous = anchorUnix + 60
  return text.replace(/\b(\d{2}):(\d{2}) UTC\b/g, (match, hh: string, mm: string) => {
    const base = new Date(anchorUnix * 1000)
    let at = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), Number(hh), Number(mm)) / 1000
    while (at >= previous) at -= 86400
    previous = at
    const local = localPart(at, lang)
    return local ? `${match} (${local})` : match
  })
}
