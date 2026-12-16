import type { ReactNode } from 'react'
import { AlertTriangle, Loader2, Plug, ShieldAlert } from 'lucide-react'
import { useT } from '@/lib/i18n'
import { SUPPORTED_CHAIN, type ErrorCode } from '@/shared/wallet'
import { Card } from '@/ui/Card'
import { ERROR_TEXT_KEYS } from './format'

/** The screens a wallet page can be in when there is no data to show. Each one says what happened and what to do. */
export function DisconnectedState({ children }: { children?: ReactNode }) {
  const t = useT()
  return (
    <Card title={t('Connect a wallet')} description={t('Meridian reads the public data of your wallet on Base Sepolia. It only reads: it never asks you to sign or send anything.')}>
      <div className="flex items-center gap-3">
        <Plug className="size-5" style={{ color: 'var(--accent)' }} aria-hidden="true" />
        {children}
      </div>
    </Card>
  )
}

export function UnsupportedNetworkState({ chainId, onSwitch, switching, failed }: { chainId?: number; onSwitch: () => void; switching: boolean; failed: boolean }) {
  const t = useT()
  return (
    <Card title={t('Unsupported network')} description={t('Meridian reads {network} only. Your wallet is on another network{id}.', { network: SUPPORTED_CHAIN.name, id: chainId === undefined ? '' : ` (${chainId})` })}>
      <div role="alert" className="flex items-start gap-3 text-sm" style={{ color: 'var(--ink-2)' }}>
        <ShieldAlert className="mt-0.5 size-5 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />
        <div className="space-y-3">
          <p>{t('Switch your wallet to {network} to see your data. This is a network switch request, not a transaction.', { network: SUPPORTED_CHAIN.name })}</p>
          <button type="button" onClick={onSwitch} disabled={switching} className="btn-primary min-h-11 rounded-full px-5 text-sm font-semibold disabled:opacity-40">
            {switching ? t('Waiting for your wallet...') : t('Switch to {network}', { network: SUPPORTED_CHAIN.name })}
          </button>
          {failed && <p style={{ color: 'var(--danger)' }}>{t('The switch was not completed. You can change the network in your wallet.')}</p>}
        </div>
      </div>
    </Card>
  )
}

export function LoadingState() {
  const t = useT()
  return (
    <Card>
      <p className="flex items-center gap-2.5 text-sm" style={{ color: 'var(--muted)' }} role="status" aria-live="polite">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('Reading your wallet on {network}...', { network: SUPPORTED_CHAIN.name })}
      </p>
    </Card>
  )
}

export function ErrorState({ code, onRetry }: { code: ErrorCode | 'unknown'; onRetry: () => void }) {
  const t = useT()
  return (
    <Card title={t('Could not read your wallet')}>
      <div role="alert" className="flex items-start gap-3 text-sm" style={{ color: 'var(--ink-2)' }}>
        <AlertTriangle className="mt-0.5 size-5 shrink-0" style={{ color: 'var(--danger)' }} aria-hidden="true" />
        <div className="space-y-3">
          <p>{t(ERROR_TEXT_KEYS[code])}</p>
          <button type="button" onClick={onRetry} className="glass-inner min-h-11 rounded-full px-5 text-sm font-semibold" style={{ color: 'var(--ink)' }}>
            {t('Try again')}
          </button>
        </div>
      </div>
    </Card>
  )
}

/** Always shown with wallet data: it says what the numbers are and are not. */
export function TestnetNote() {
  const t = useT()
  return (
    <p className="text-xs leading-relaxed" style={{ color: 'var(--subtle)' }}>
      {t('{network} is a test network. Its tokens have no market value, so Meridian shows no prices or totals.', { network: SUPPORTED_CHAIN.name })}
    </p>
  )
}
