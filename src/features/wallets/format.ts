import { T, localeTag, useI18n, type Lang } from '@/lib/i18n'
import { formatAmount } from '@/shared/units'
import type { ActivityType } from '@/shared/interpret'
import { SUPPORTED_CHAIN, type ActivityItem, type ErrorCode, type TokenHolding, type TxStatus } from '@/shared/wallet'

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

export const TYPE_LABELS: Record<ActivityType, string> = {
  'transfer-received': T('Received'),
  'transfer-sent': T('Sent'),
  'transfer-self': T('Sent to self'),
  approval: T('Token approval'),
  bet: T('Bet'),
  'create-market': T('Market creation'),
  'contract-interaction': T('Contract interaction'),
  'contract-creation': T('Created a contract'),
  unidentified: T('Unidentified activity'),
}

export const STATUS_LABELS: Record<TxStatus, string> = {
  success: T('Completed'),
  failed: T('Failed'),
  pending: T('Pending'),
  unknown: T('Status unknown'),
}

/** The transaction link, only when the hash is a real transaction hash and the link is exactly the Base Sepolia explorer page of that hash. */
export function txExplorerUrl(item: Pick<ActivityItem, 'hash' | 'explorerUrl'>): string | null {
  if (!/^0x[0-9a-fA-F]{64}$/.test(item.hash)) return null
  return item.explorerUrl === `${SUPPORTED_CHAIN.explorerUrl}/tx/${item.hash}` ? item.explorerUrl : null
}

const MAX_UINT256 = (2n ** 256n - 1n).toString()
export const isMaxApproval = (raw: string) => raw === MAX_UINT256
