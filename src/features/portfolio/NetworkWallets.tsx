import { Link } from '@/app/router'
import { useMoney, shortAddress } from './format'
import type { SavedWallet } from './model'
import { pairKey, useReads, type ReadsMap } from './reads'
import { useWallets } from './store'

/** The followed addresses that are read on this network, each leading to its own page on it. Only names and times: nothing of theirs is mixed into the network's figures. */
export function NetworkWallets({ networkKey }: { networkKey: string }) {
  const reads = useReads()
  return <NetworkWalletsList wallets={useWallets()} networkKey={networkKey} reads={reads} />
}

export function NetworkWalletsList({ wallets, networkKey, reads }: { wallets: SavedWallet[]; networkKey: string; reads: ReadsMap }) {
  const { t, time } = useMoney()
  const mine = wallets.filter((w) => w.networks.includes(networkKey))
  if (mine.length === 0) return null
  return (
    <ul className="mb-3 space-y-1" aria-label={t('Addresses you follow on this network')}>
      {mine.map((w) => {
        const at = reads[pairKey(w.id, networkKey)]?.balance.at
        return (
          <li key={w.id}>
            <Link to={`/wallets?wallet=${encodeURIComponent(w.id)}&network=${networkKey}`} className="glass-inner flex min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-xl px-3 py-1.5 text-sm" aria-label={t('Open {name} on this network', { name: w.label })}>
              <span className="font-semibold" style={{ color: 'var(--ink)' }}>{w.label} <span className="font-normal" style={{ color: 'var(--subtle)' }}>{shortAddress(w.address)}</span></span>
              <span className="text-xs" style={{ color: 'var(--subtle)' }}>{at ? t('read {time}', { time: time(at) }) : t('not read yet')}</span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
