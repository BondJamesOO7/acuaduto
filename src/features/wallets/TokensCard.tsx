import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { shortAddress } from '@/shared/address'
import { SUPPORTED_CHAIN, type Section, type TokenHolding } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { safeLogoUrl, useFormatters } from './format'
import { CopyButton, ExplorerLink, SectionProblem } from './parts'

/**
 * One token. Name, symbol and logo are set by whoever created the token: they are shown as given, never as a verified
 * identity, and a missing one gets a neutral fallback. The amount is exact (no rounding up) and the full value is in the tooltip.
 */
export function TokenRow({ token }: { token: TokenHolding }) {
  const f = useFormatters()
  const logo = safeLogoUrl(token)
  const name = token.name ?? f.t('Unknown token')
  const symbol = token.symbol ?? shortAddress(token.contract)
  const amount = f.amount(token.raw, token.decimals)
  const full = token.formatted !== null ? `${token.formatted} ${token.symbol ?? ''}`.trim() : `${token.raw} (${f.t('raw units')})`
  return (
    <li className="glass-inner flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl px-3 py-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }} aria-hidden="true">
        {logo ? <img src={logo} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-9 object-cover" /> : symbol.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 basis-40">
        <span className="block truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>{name}</span>
        <span className="block truncate text-xs" style={{ color: 'var(--subtle)' }}>
          {symbol} · <span className="mono">{shortAddress(token.contract)}</span>
          {token.flags.includes('missing-metadata') && ` · ${f.t('Incomplete token data')}`}
          {token.flags.includes('possible-spam') && ` · ${f.t('Possible spam')}`}
        </span>
      </span>
      <span className="shrink-0 text-right text-sm font-semibold tabular-nums" style={{ color: 'var(--ink)' }} title={full}>
        {amount !== null ? `${amount}${token.symbol ? ` ${token.symbol}` : ''}` : f.t('{raw} (raw units)', { raw: token.raw.length > 14 ? `${token.raw.slice(0, 14)}...` : token.raw })}
      </span>
      <span className="flex shrink-0 items-center">
        <CopyButton value={token.contract} label={f.t('Copy the contract address')} />
        <ExplorerLink url={`${SUPPORTED_CHAIN.explorerUrl}/token/${token.contract}`} label={f.t('Open the token in the explorer')} />
      </span>
    </li>
  )
}

export function TokensCard({ section, items, hasMore, loadingMore, onLoadMore }: { section: Section<unknown>; items: TokenHolding[]; hasMore: boolean; loadingMore: boolean; onLoadMore: () => void }) {
  const t = useT()
  const [showSpam, setShowSpam] = useState(false)
  const normal = items.filter((i) => !i.flags.includes('possible-spam'))
  const spam = items.filter((i) => i.flags.includes('possible-spam'))
  return (
    <Card title={t('Tokens')} description={t('Found by an indexer. Name and symbol are set by whoever created the token and are not verified: a token called USDC is not necessarily the official USDC.')}>
      {section.status === 'error' ? (
        <SectionProblem error={section.error} />
      ) : items.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>{t('No tokens found for this wallet.')}</p>
      ) : (
        <div className="space-y-3">
          <p className="text-xs tabular-nums" style={{ color: 'var(--subtle)' }}>
            {hasMore ? t('Tokens loaded: {n}. More are available.', { n: items.length }) : t('Tokens found: {n}', { n: items.length })}
          </p>
          <ul className="space-y-2">
            {normal.map((token) => (
              <TokenRow key={token.contract} token={token} />
            ))}
          </ul>
          {spam.length > 0 && (
            <div>
              <button type="button" onClick={() => setShowSpam((v) => !v)} aria-expanded={showSpam} className="min-h-11 text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--ink-2)' }}>
                {showSpam ? t('Hide possible spam tokens') : t('Show {n} possible spam tokens', { n: spam.length })}
              </button>
              {showSpam && (
                <ul className="mt-2 space-y-2">
                  {spam.map((token) => (
                    <TokenRow key={token.contract} token={token} />
                  ))}
                </ul>
              )}
            </div>
          )}
          {hasMore && (
            <button type="button" onClick={onLoadMore} disabled={loadingMore} className="glass-inner flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold disabled:opacity-40" style={{ color: 'var(--ink)' }}>
              {loadingMore && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} {t('Load more tokens')}
            </button>
          )}
        </div>
      )}
    </Card>
  )
}
