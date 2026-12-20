import { useMemo } from 'react'
import type { Portfolio } from './model'
import { diffSnapshots, snapshotOf, type ChangeSettings, type Snapshot } from './snapshots'

/** What changed between the previous reading of the same addresses and the current one. */
export function useReport(base: Portfolio | null, snapshots: Snapshot[], key: string, settings: ChangeSettings) {
  return useMemo(() => {
    if (!base) return null
    const older = snapshots.filter((s) => s.walletsKey === key && Date.parse(s.at) < Date.parse(base.generatedAt))
    return diffSnapshots(older[older.length - 1] ?? null, snapshotOf(base, key), settings)
  }, [base, snapshots, key, settings])
}
