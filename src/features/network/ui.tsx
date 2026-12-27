import { useState } from 'react'
import { Link2, Search, Wallet } from 'lucide-react'
import { T, useI18n } from '@/lib/i18n'
import { shortAddress } from '@/shared/address'
import { NETWORKS, familyOfAddress, hasCapability, networkByKey, parseNetworkAddress, type CapabilityKey, type NetworkDef, type NetworkFamily, type NetworkState } from '@/shared/networks'
import { NETWORK_LOGOS } from './logos'
import { Link } from '@/app/router'
import { clearLookupIntent, setLookup, useLookupIntent, useSelection } from './selection'

export const STATE_TEXT: Record<NetworkState, string> = { active: T('Active'), limited: T('Limited'), planned: T('Planned'), unavailable: T('Unavailable') }
export const FAMILY_TEXT: Record<NetworkFamily, string> = { evm: T('EVM'), solana: T('Solana'), sui: T('Sui'), cardano: T('Cardano'), ton: T('TON'), tron: T('TRON'), near: T('NEAR') }
export const ENV_TEXT = { mainnet: T('Mainnet'), testnet: T('Testnet') } as const
const CAP_TEXT: Record<CapabilityKey, string> = { balance: T('Balance'), tokens: T('Tokens'), activity: T('Activity'), analysis: T('Analysis') }
const CAP_STATE_TEXT = { available: T('available'), limited: T('limited'), unavailable: T('not available') } as const

/** The backdrop that keeps each logo sharp in both themes: dark behind bright marks, white behind the others. */
const CHIP_BACKGROUND: Record<string, string> = { hyperevm: '#062a25', near: '#0b1118', 'robinhood-chain': '#111500' }
/** Optical corrections: a solid square looks bigger than it is, and the TON shape sits high. */
const LOGO_CLASS: Record<string, string> = { base: 'size-4 rounded-[3px]', 'base-sepolia': 'size-4 rounded-[3px]', ton: 'size-5 translate-y-px' }

export function NetworkChip({ net }: { net: NetworkDef }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full" style={{ background: CHIP_BACKGROUND[net.key] ?? '#ffffff', boxShadow: `0 0 0 1.5px ${net.color}` }}>
      <img src={NETWORK_LOGOS[net.key]} alt="" width={20} height={20} className={LOGO_CLASS[net.key] ?? 'size-5'} />
    </span>
  )
}

/** The network's own logo and name, with a discreet accent in its own colour. The accent is a small mark, never a background. */
export function NetworkMark({ net, showEnv = true }: { net: NetworkDef; showEnv?: boolean }) {
  const { t } = useI18n()
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <NetworkChip net={net} />
      <span className="min-w-0 truncate text-sm font-semibold" style={{ color: 'var(--ink)' }}>
        {net.name}
        {showEnv && net.environment === 'testnet' && <span className="ml-1.5 text-xs font-normal" style={{ color: 'var(--subtle)' }}>{t(ENV_TEXT.testnet)}</span>}
      </span>
    </span>
  )
}

export function StateBadge({ state }: { state: NetworkState }) {
  const { t } = useI18n()
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--ink-2)' }}>
      {/* The state is also told by a dot of its colour; the words keep the readable text colour. */}
      <span aria-hidden="true" className="size-1.5 rounded-full" style={{ background: state === 'active' ? 'var(--success)' : state === 'unavailable' ? 'var(--danger)' : 'var(--accent)' }} />
      {t(STATE_TEXT[state])}
    </span>
  )
}

/** What can be read on this network, capability by capability, with what is missing. Nothing is shown as supported that is not. */
export function Capabilities({ net }: { net: NetworkDef }) {
  const { t } = useI18n()
  return (
    <ul className="grid gap-1.5 text-xs sm:grid-cols-2" aria-label={t('What can be read')}>
      {(Object.keys(CAP_TEXT) as CapabilityKey[]).map((k) => {
        const c = net.capabilities[k]
        return (
          <li key={k} style={{ color: 'var(--ink-2)' }}>
            <span className="font-semibold">{t(CAP_TEXT[k])}:</span> {t(CAP_STATE_TEXT[c.state])}
            {c.note && c.state !== 'available' ? <span style={{ color: 'var(--subtle)' }}> · {t(c.note)}</span> : null}
          </li>
        )
      })}
    </ul>
  )
}

const FIELD = 'glass-inner min-h-11 w-full rounded-2xl px-4 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'

/** Asks for a public address and a network. It validates the address in the network's own format and never converts one to another. */
function LookupForm({ onDone }: { onDone: () => void }) {
  const { t } = useI18n()
  const selection = useSelection()
  const intent = useLookupIntent()
  const [networkKey, setNetworkKey] = useState(intent ?? (selection.source === 'lookup' ? selection.network.key : 'ethereum-sepolia'))
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const net = networkByKey(networkKey) as NetworkDef
  const readable = NETWORKS.filter((n) => n.state === 'active' || n.state === 'limited')

  const submit = () => {
    const address = parseNetworkAddress(net, text)
    if (!address) {
      const family = text.trim() ? familyOfAddress(text) : null
      setProblem(family && family !== net.family ? t('This address looks like type {family}, which {network} does not use. Choose a network of that type. Addresses are never converted.', { family: t(FAMILY_TEXT[family]), network: net.name }) : t('This is not a valid address for {network} (address type: {family}).', { family: t(FAMILY_TEXT[net.family]), network: net.name }))
      return
    }
    setProblem(null)
    setLookup({ network: net.key, address })
    clearLookupIntent()
    onDone()
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      className="space-y-3"
      noValidate
    >
      <label className="block space-y-1">
        <span className="text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{t('Network')}</span>
        <select value={networkKey} onChange={(e) => (setNetworkKey(e.target.value), setProblem(null))} className={FIELD} style={{ color: 'var(--ink)' }}>
          {readable.map((n) => (
            <option key={n.key} value={n.key}>{`${n.name} (${t(STATE_TEXT[n.state])})`}</option>
          ))}
        </select>
      </label>
      <label className="block space-y-1">
        <span className="text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{t('Public address')}</span>
        <input value={text} onChange={(e) => (setText(e.target.value), setProblem(null))} placeholder={t('Paste a public address')} autoComplete="off" spellCheck={false} aria-invalid={problem !== null} className={`${FIELD} mono`} style={{ color: 'var(--ink)' }} />
      </label>
      {problem && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{problem}</p>}
      <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Read only. Nothing is connected, signed or sent, and Acuaduto never asks for a seed phrase or a private key.')}</p>
      <Capabilities net={net} />
      <button type="submit" className="btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold">
        <Search className="size-4" aria-hidden="true" /> {t('Look up')}
      </button>
    </form>
  )
}

/** Always at the top of the app: which network and which address everything below is about, and where it came from. */
export function SelectionBar() {
  const { t } = useI18n()
  const sel = useSelection()
  const [openByUser, setOpen] = useState(false)
  const intent = useLookupIntent()
  // A network page can open the form on its network. Closing it by hand clears that request.
  const open = openByUser || intent !== null
  const net = sel.network
  // When a network page asked for the lookup, the link already points to that network.
  const aboutNet = (intent ? networkByKey(intent) : null) ?? net
  return (
    <section aria-label={t('What you are looking at')} className="glass mb-4 rounded-3xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <NetworkMark net={net} />
          <StateBadge state={net.state} />
          <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: 'var(--surface-strong)', color: 'var(--subtle)' }} title={t('The kind of network, a technical detail. It is not the identity of the chain.')}>{t(FAMILY_TEXT[net.family])}</span>
          <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--muted)' }}>
            {sel.source === 'lookup' ? <Link2 className="size-3.5" aria-hidden="true" /> : <Wallet className="size-3.5" aria-hidden="true" />}
            {sel.source === 'lookup' ? t('Public address') : t('Connected wallet')}
            {sel.address ? <span className="mono" title={sel.address} style={{ color: 'var(--ink-2)' }}>{shortAddress(sel.address)}</span> : <span>{t('none')}</span>}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => { if (open) clearLookupIntent(); setOpen(!open) }} aria-expanded={open} className="glass-inner inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold" style={{ color: 'var(--ink)' }}>
            <Search className="size-4" aria-hidden="true" /> {t('Look up an address')}
          </button>
          <Link to={`/networks/${aboutNet.key}`} className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
            {t('About {network}', { network: aboutNet.name })}
          </Link>
          {sel.source === 'lookup' && (
            <button type="button" onClick={() => setLookup(null)} className="min-h-11 rounded-full px-3 text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>
              {t('Use the connected wallet')}
            </button>
          )}
        </div>
      </div>
      {net.state !== 'active' && net.blocker && <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>{t(net.blocker)}</p>}
      {open && (
        <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--surface-strong)' }}>
          <LookupForm onDone={() => setOpen(false)} />
        </div>
      )}
    </section>
  )
}

export { hasCapability }
