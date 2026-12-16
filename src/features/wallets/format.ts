import { T, localeTag, useI18n, type Lang } from '@/lib/i18n'
import { formatAmount } from '@/shared/units'
import { SUPPORTED_CHAIN, type ActivityItem, type ErrorCode, type TokenHolding } from '@/shared/wallet'

/** Formatters bound to the current language. Amounts come from exact integer strings and are cut, never rounded. */
export function useFormatters() {
  const { lang, t } = useI18n()
  return { lang, t, ...formattersFor(lang) }
}

export function formattersFor(lang: Lang) {
  const locale = localeTag(lang)
  return {
    amount: (raw: string, decimals: number | null, maxFraction = 6): string | null => (decimals === null ? null : formatAmount(raw, decimals, { locale, maxFraction })),
    time: (iso: string | null): string => (iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : ''),
  }
}

/** Only links to the Base Sepolia explorer are ever rendered, whatever the API sent. */
export function safeExplorerUrl(url: string): string | null {
  return url.startsWith(`${SUPPORTED_CHAIN.explorerUrl}/`) ? url : null
}

/** Only https images are loaded for token logos. */
export function safeLogoUrl(token: Pick<TokenHolding, 'logoUrl'>): string | null {
  return token.logoUrl && token.logoUrl.startsWith('https://') ? token.logoUrl : null
}

export const ERROR_TEXT_KEYS: Record<ErrorCode | 'unknown', string> = {
  invalid_address: T('The wallet address is not valid.'),
  unsupported_chain: T('Only Base Sepolia is supported.'),
  invalid_parameter: T('The request was not valid.'),
  method_not_allowed: T('The request was not valid.'),
  rate_limited: T('Too many requests. Try again in a minute.'),
  provider_timeout: T('The data provider took too long to answer.'),
  provider_rate_limited: T('The data provider is limiting requests. Try again in a minute.'),
  provider_blocked: T('The data provider refused the request.'),
  provider_unavailable: T('The data provider is not available right now.'),
  provider_bad_response: T('The data provider sent a response that could not be read.'),
  provider_disabled: T('This data source is turned off on this server.'),
  internal_error: T('Something went wrong on the server.'),
  unknown: T('Something went wrong. Try again.'),
}

export function activityTitleKey(item: ActivityItem): string {
  if (item.kind === 'contract-creation') return T('Created a contract')
  if (item.kind === 'contract-call') return T('Contract call')
  if (item.kind === 'native-transfer' || item.kind === 'token-transfer') {
    if (item.direction === 'incoming') return T('Received')
    if (item.direction === 'outgoing') return T('Sent')
    if (item.direction === 'self') return T('Sent to self')
    return T('Transfer')
  }
  return T('Transaction')
}
