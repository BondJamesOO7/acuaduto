import { useState } from 'react'
import { ConnectKitButton } from 'connectkit'
import { useAccount } from 'wagmi'
import { Link } from '@/app/router'
import { T, useI18n } from '@/lib/i18n'
import { NETWORKS, familyOfAddress, networkByKey, type NetworkFamily } from '@/shared/networks'
import { Card } from '@/ui/Card'
import { Assets } from './Assets'
import { Coverage } from './Coverage'
import { useMoney } from './format'
import { useLookup, type LookupProblem } from './lookup'
import { commitReads, getReads, pairKey } from './reads'
import { DEFAULT_NETWORKS, addWallet, networksOfFamily, useWallets } from './store'

const FAMILY_NAME: Record<NetworkFamily, string> = { evm: T('EVM'), solana: T('Solana'), sui: T('Sui'), cardano: T('Cardano'), ton: T('TON'), tron: T('TRON'), near: T('NEAR') }
const FORMAT: Record<NetworkFamily, string> = {
  evm: T('An EVM address is 0x followed by 40 hexadecimal characters.'),
  solana: T('A Solana address has 32 to 44 characters in base58.'),
  sui: T('A Sui address is 0x followed by 64 hexadecimal characters.'),
  cardano: T('A Cardano address starts with addr1 (payment) or stake1 (stake) and has a valid checksum.'),
  ton: T('A TON address has 48 characters (UQ... or EQ...) with a valid checksum, or the raw form 0:... with 64 hexadecimal characters.'),
  tron: T('A TRON address starts with T and has 34 characters in base58, with a valid checksum.'),
  near: T('A NEAR account is a name such as alice.near, or 64 hexadecimal characters.'),
}
const input = 'min-h-11 w-full rounded-xl border px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]'
const inputStyle = { background: 'var(--inner-bg)', borderColor: 'var(--border)', color: 'var(--ink)' }

/** The words of a problem, in the terms of the network chosen: an EVM rule is never applied to a Solana address, nor the other way round. */
function problemText(problem: LookupProblem, address: string, networks: string[], t: (s: string, v?: Record<string, string | number>) => string): string {
  if (problem === 'no-network') return t('Choose at least one network to look at.')
  const expected = networkByKey(networks[0] ?? '')?.family ?? 'evm'
  if (problem === 'wrong-network') {
    const found = familyOfAddress(address)
    const bad = networks.find((k) => networkByKey(k)?.family !== found)
    return t('This looks like a {found} address, but {network} uses {expected} addresses.', { found: found ? t(FAMILY_NAME[found]) : '', network: networkByKey(bad ?? networks[0] ?? '')?.name ?? '', expected: t(FAMILY_NAME[expected]) })
  }
  return `${t('That is not a valid address.')} ${t(FORMAT[expected])}`
}

function Chips({ family, selected, onChange }: { family: NetworkFamily; selected: string[]; onChange: (next: string[]) => void }) {
  const { t } = useI18n()
  const list = networksOfFamily(family)
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-semibold" style={{ color: 'var(--subtle)' }}>{t('Network')}</legend>
      <div className="flex flex-wrap gap-2">
        {list.map((k) => {
          const net = networkByKey(k)
          const on = selected.includes(k)
          return (
            <label key={k} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm focus-within:outline focus-within:outline-2 focus-within:outline-[var(--accent)]" style={{ background: on ? 'var(--surface-strong)' : 'transparent', borderColor: on ? 'var(--accent)' : 'var(--border)', color: 'var(--ink)' }}>
              <input type="checkbox" className="sr-only" checked={on} onChange={() => onChange(on ? selected.filter((x) => x !== k) : [...selected, k])} />
              <span aria-hidden="true" className="size-2 rounded-full" style={{ background: net?.color }} />
              {net?.name}{net?.environment === 'testnet' ? ` · ${t('test network')}` : ''}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/** Connecting a wallet and looking up a public address are two ways in, with the same weight. Neither is needed to use the other. */
export function AccessModes({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n()
  const { usd, time } = useMoney()
  const wallets = useWallets()
  const { addresses, isConnected, chainId } = useAccount()
  const lookup = useLookup()
  const [address, setAddress] = useState('')
  const [networks, setNetworks] = useState<string[]>([])
  const [label, setLabel] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [followed, setFollowed] = useState<string | null>(null)
  const family = familyOfAddress(address)
  // The format fixes the family. A family with one network fixes the network too (and it can still be changed); an EVM address does not say which network, so the person chooses.
  const offered = family ? networksOfFamily(family) : []
  const chosen = networks.filter((k) => offered.includes(k))
  const effective = family && offered.length === 1 && chosen.length === 0 ? offered : chosen

  const onAddress = (v: string) => {
    setAddress(v)
    setError(null)
    setFollowed(null)
    setNetworks([])
  }
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFollowed(null)
    const problem = lookup.start(address.trim(), effective)
    setError(problem ? problemText(problem, address.trim(), effective.length ? effective : [DEFAULT_NETWORKS[family ?? 'evm'][0] ?? ''], t) : null)
  }
  const follow = () => {
    if (lookup.state.status !== 'done') return
    const r = addWallet({ label, address: lookup.state.wallet.address, networks: lookup.state.wallet.networks, origin: 'manual' })
    if (r.ok) {
      // What was just read is a real reading: keep it, so following does not read the same address again.
      let next = getReads()
      for (const k of lookup.state.wallet.networks) {
        const pair = lookup.state.reads[pairKey('lookup', k)]
        if (pair) next = { ...next, [pairKey(r.wallet.id, k)]: pair }
      }
      commitReads(next)
    }
    setFollowed(r.ok ? (r.merged.length > 0 ? t('Already followed. Added the networks: {n}.', { n: r.merged.length }) : t('Now followed.')) : r.reason === 'already-followed' ? t('Already followed on these networks.') : t('The list is full. Remove an address to add another.'))
  }

  // Connected: every address the wallet shares, to choose from. Which networks are read is chosen, never assumed from the connection.
  const connected = [...(addresses ?? [])].map((a) => a.toLowerCase())
  const connectedChain = NETWORKS.find((n) => n.chainId !== undefined && n.chainId === chainId)
  const [picked, setPicked] = useState<string[]>([])
  const [connNets, setConnNets] = useState<string[]>([])
  const followConnected = () => {
    const nets = connNets.length > 0 ? connNets : connectedChain ? [connectedChain.key] : []
    for (const a of picked.length ? picked : connected) addWallet({ address: a, networks: nets, origin: 'connected' })
    setPicked([])
  }

  return (
    <div className={`grid gap-4 ${compact ? '' : 'lg:grid-cols-2'}`}>
      <Card className="order-2 min-w-0 lg:order-1" title={t('Connect a wallet')} description={t('Optional. The extension only tells Meridian which public addresses it has. Nothing is signed and nothing can be sent.')}>
        {!isConnected ? (
          <div className="flex flex-wrap items-center gap-3"><ConnectKitButton /><span className="text-xs" style={{ color: 'var(--subtle)' }}>{t('No extension? Look up a public address instead.')}</span></div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{t('Addresses this wallet shares:')}</p>
            <ul className="space-y-1">
              {connected.map((a) => {
                const already = wallets.some((w) => w.address === a)
                return (
                  <li key={a}>
                    <label className="flex min-h-11 items-center gap-2 text-sm" style={{ color: 'var(--ink)' }}>
                      <input type="checkbox" className="size-5" checked={picked.includes(a)} onChange={() => setPicked(picked.includes(a) ? picked.filter((x) => x !== a) : [...picked, a])} />
                      <span className="break-all">{a}</span>
                      {already && <span className="text-xs" style={{ color: 'var(--subtle)' }}>{t('already followed')}</span>}
                    </label>
                  </li>
                )
              })}
            </ul>
            <Chips family="evm" selected={connNets.length ? connNets : connectedChain ? [connectedChain.key] : []} onChange={setConnNets} />
            <p className="text-xs" style={{ color: 'var(--subtle)' }}>{t('Being connected on one network does not mean the others were read: only the networks chosen here are.')}</p>
            <button type="button" onClick={followConnected} disabled={picked.length === 0 && connected.length === 0} className="btn-primary min-h-11 rounded-full px-5 text-sm font-semibold disabled:opacity-50">{t('Follow the selected addresses')}</button>
          </div>
        )}
      </Card>

      <Card className="order-1 min-w-0 lg:order-2" title={t('Look up a public address')} description={t('No extension and no connection needed. Paste an address, choose the network, and read it. Public addresses and what they did on a blockchain are public information.')}>
        <form onSubmit={submit} className="space-y-3">
          <input aria-label={t('Public address')} placeholder={t('Paste or type a public address')} value={address} onChange={(e) => onAddress(e.target.value)} spellCheck={false} autoCapitalize="off" autoComplete="off" inputMode="text" className={input} style={inputStyle} aria-invalid={error !== null} />
          {family ? (
            <>
              <p className="text-xs" style={{ color: 'var(--subtle)' }}>{family === 'evm' ? t('This is an EVM address. It does not say which network to read: choose one or more.') : t('This is a {family} address.', { family: t(FAMILY_NAME[family]) })}</p>
              <Chips family={family} selected={effective} onChange={setNetworks} />
              {family === 'evm' && <button type="button" onClick={() => setNetworks(DEFAULT_NETWORKS.evm)} className="min-h-9 text-xs font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('Choose all the main EVM networks')}</button>}
            </>
          ) : address.trim() !== '' ? (
            <p className="text-xs" style={{ color: 'var(--danger)' }}>{t('That is not a valid address.')} {t('Supported: EVM, Solana, Sui, Cardano, TON, TRON and NEAR.')}</p>
          ) : null}
          <button type="submit" disabled={address.trim() === '' || lookup.state.status === 'reading'} className="btn-primary min-h-11 rounded-full px-5 text-sm font-semibold disabled:opacity-50">{lookup.state.status === 'reading' ? t('Reading...') : t('Look up')}</button>
          {error && <p role="alert" className="text-sm" style={{ color: 'var(--danger)' }}>{error}</p>}
        </form>
        {lookup.state.status === 'done' && (
          <div className="mt-4 space-y-3 border-t pt-3" style={{ borderColor: 'var(--border)' }}>
            {lookup.state.portfolio ? (
              <>
                <p className="text-sm" style={{ color: 'var(--ink-2)' }}>
                  {t('Estimated value of this address on the networks read: {value}. Read {time}.', { value: usd(lookup.state.portfolio.totalUsd), time: time(lookup.state.at) })}
                </p>
                <Assets holdings={lookup.state.portfolio.holdings} wallets={[lookup.state.wallet]} total={lookup.state.portfolio.totalUsd} />
                <Coverage portfolio={lookup.state.portfolio} wallets={[lookup.state.wallet]} onRetry={(k) => lookup.retry(k)} />
              </>
            ) : (
              <p className="text-sm" style={{ color: 'var(--ink-2)' }}>{t('Nothing could be read from this address on the networks chosen. That says nothing about it being empty.')}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label={t('Name (optional)')} placeholder={t('Name (optional)')} value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} className={`${input} sm:max-w-xs`} style={inputStyle} />
              <button type="button" onClick={follow} className="btn-primary min-h-11 rounded-full px-5 text-sm font-semibold">{t('Follow this address')}</button>
              <button type="button" onClick={lookup.clear} className="min-h-11 rounded-full px-4 text-sm font-semibold hover:bg-[var(--hover)]" style={{ color: 'var(--ink)' }}>{t('Close')}</button>
            </div>
            {followed && <p role="status" className="text-sm" style={{ color: 'var(--ink-2)' }}>{followed} <Link to="/wallets" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--accent)' }}>{t('See the whole portfolio')}</Link></p>}
          </div>
        )}
        {lookup.state.status === 'reading' && <p role="status" className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>{t('Reading the address on the networks chosen...')}</p>}
      </Card>
    </div>
  )
}
