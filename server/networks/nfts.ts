import { EngineError } from '../engine/errors.js'
import type { NSection, NativeNft, NftCollectionInfo, NftsPage } from '../../src/shared/networkData.js'
import { nftSupport } from '../../src/shared/nfts.js'
import { explorerLink, type NetworkDef } from '../../src/shared/networks.js'
import { parseNearAccount } from '../../src/shared/near.js'
import { friendlyTon, parseTonAccount, parseTonAddress } from '../../src/shared/ton.js'
import { Caller, bad, decodeCursor, encodeCursor, integer, isRecord, rawAmount, str, type ReaderDeps } from './common.js'
import { FASTNEAR_HOST, nearCallers, nearView } from './near.js'
import { GAP_MS, TONAPI_HOST } from './ton.js'

const TON_PAGE = 25
const NEAR_COLLECTIONS_PER_PAGE = 4
const NEAR_TOKENS_PER_COLLECTION = 5

/** Text from a token's own metadata: control characters out, length capped. It is shown as plain text, never as markup. */
const clean = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim() : ''
  return s ? s.slice(0, max) : null
}

export interface NftResponse {
  network: { key: string; scope: string }
  address: string
  section: 'nfts'
  generatedAt: string
  result: NSection<NftsPage>
}

export interface NftServiceOptions {
  deps?: ReaderDeps
  now?: () => number
  ttlMs?: number
}

/**
 * NFTs an address holds, read only. TON: TonAPI lists them with the source's own trust flag (flagged scam items are left out and
 * counted). NEAR: FastNEAR names the collections the account has touched, and each collection contract says how many tokens the
 * account holds now and lists the first few; a contract that does not answer is reported as unreadable, never as empty. Nothing is
 * priced and no picture is fetched or shown.
 */
export function createNftService(options: NftServiceOptions = {}) {
  const now = options.now ?? Date.now
  const ttl = options.ttlMs ?? 60_000
  const deps = options.deps ?? { timeoutMs: 9000 }
  const tonapi = new Caller([TONAPI_HOST], deps, { concurrency: 1, minGapMs: deps.paceMs ?? GAP_MS })
  const near = nearCallers(deps)
  const cache = new Map<string, { at: number; value: NSection<NftsPage> }>()
  const inflight = new Map<string, Promise<NSection<NftsPage>>>()

  async function ton(net: NetworkDef, address: string, cursor: string | null): Promise<NftsPage> {
    const a = parseTonAddress(address)
    if (!a) throw new EngineError('invalid_address')
    const offset = cursor ? Number(decodeCursor(cursor).offset) : 0
    if (!Number.isInteger(offset) || offset < 0 || offset > 100_000) throw new EngineError('invalid_parameter')
    const url = new URL(`https://${TONAPI_HOST}/v2/accounts/${a}/nfts`)
    url.searchParams.set('limit', String(TON_PAGE))
    url.searchParams.set('offset', String(offset))
    url.searchParams.set('indirect_ownership', 'false')
    const out = await tonapi.call(url)
    if (!isRecord(out) || !Array.isArray(out.nft_items)) throw bad()
    const items: NativeNft[] = []
    let hidden = 0
    for (const row of out.nft_items) {
      if (!isRecord(row)) continue
      const acc = typeof row.address === 'string' ? parseTonAccount(row.address) : null
      if (!acc) continue
      if (row.trust === 'blacklist') {
        hidden++
        continue
      }
      const id = friendlyTon(acc)
      const meta = isRecord(row.metadata) ? row.metadata : {}
      const col = isRecord(row.collection) ? row.collection : null
      const colAcc = col && typeof col.address === 'string' ? parseTonAccount(col.address) : null
      items.push({
        id,
        collectionId: colAcc ? friendlyTon(colAcc) : null,
        collectionName: col ? clean(col.name, 80) : null,
        // The index of a TON NFT can exceed what a JSON number holds exactly, so the token is identified by its address.
        tokenId: id,
        name: clean(meta.name, 80),
        trust: row.trust === 'whitelist' ? 'verified' : 'unverified',
        explorerUrl: explorerLink(net, 'address', id),
      })
    }
    const more = out.nft_items.length === TON_PAGE
    return { items, nextCursor: more ? encodeCursor({ offset: offset + TON_PAGE }) : null, hidden, coverage: nftSupport(net).note }
  }

  async function nearNfts(net: NetworkDef, address: string, cursor: string | null): Promise<NftsPage> {
    const a = parseNearAccount(address)
    if (!a) throw new EngineError('invalid_address')
    const list = await near.fast.call(new URL(`https://${FASTNEAR_HOST}/v1/account/${a}/nft`))
    if (!isRecord(list) || !Array.isArray(list.tokens)) throw bad()
    const contracts = [...new Set(list.tokens.flatMap((t: unknown) => (isRecord(t) && typeof t.contract_id === 'string' && parseNearAccount(t.contract_id) ? [t.contract_id] : [])))].slice(0, 400)
    const start = cursor ? Number(decodeCursor(cursor).offset) : 0
    if (!Number.isInteger(start) || start < 0 || start > 100_000) throw new EngineError('invalid_parameter')
    const slice = contracts.slice(start, start + NEAR_COLLECTIONS_PER_PAGE)
    const items: NativeNft[] = []
    const collections: NftCollectionInfo[] = []
    for (const contract of slice) {
      try {
        const supply = rawAmount(await nearView(near.rpc, contract, 'nft_supply_for_owner', { account_id: a }))
        const count = supply === null ? null : integer(supply)
        let name: string | null = null
        try {
          const m = await nearView(near.rpc, contract, 'nft_metadata', {})
          name = isRecord(m) ? clean(m.name, 80) : null
        } catch {
          name = null
        }
        if (count === null) throw bad()
        let shown = 0
        if (count > 0) {
          const tokens = await nearView(near.rpc, contract, 'nft_tokens_for_owner', { account_id: a, from_index: '0', limit: NEAR_TOKENS_PER_COLLECTION })
          if (!Array.isArray(tokens)) throw bad()
          for (const t of tokens) {
            if (!isRecord(t)) continue
            const tokenId = str(t.token_id)
            if (!tokenId || tokenId.length > 128) continue
            const meta = isRecord(t.metadata) ? t.metadata : {}
            items.push({
              id: `${contract}#${tokenId}`,
              collectionId: contract,
              collectionName: name,
              tokenId,
              name: clean(meta.title, 80) ?? `#${clean(tokenId, 40) ?? ''}`,
              trust: 'unknown',
              explorerUrl: `${net.explorer.base}/nft-token/${contract}/${encodeURIComponent(tokenId)}`,
            })
            shown++
          }
        }
        collections.push({ id: contract, name, count, shown, readable: true })
      } catch {
        // A contract that is not a standard NFT contract, or whose answer is too large, cannot be read. That is said, not hidden.
        collections.push({ id: contract, name: null, count: null, shown: 0, readable: false })
      }
    }
    const next = start + NEAR_COLLECTIONS_PER_PAGE
    return { items, collections, nextCursor: next < contracts.length ? encodeCursor({ offset: next }) : null, coverage: nftSupport(net).note }
  }

  async function compute(net: NetworkDef, address: string, cursor: string | null): Promise<NSection<NftsPage>> {
    try {
      if (net.key === 'ton') return { status: 'ok', data: await ton(net, address, cursor) }
      if (net.key === 'near') return { status: 'ok', data: await nearNfts(net, address, cursor) }
      return { status: 'unsupported', reason: nftSupport(net).note }
    } catch (e) {
      return { status: 'error', error: { code: e instanceof EngineError ? e.code : 'provider_unavailable' } }
    }
  }

  return {
    async read(net: NetworkDef, address: string, cursor: string | null): Promise<NftResponse> {
      const key = `${net.scope}|${address}|${cursor ?? ''}`
      const hit = cache.get(key)
      let value: NSection<NftsPage>
      if (hit && now() - hit.at < ttl) value = hit.value
      else {
        const running = inflight.get(key)
        const job = running ?? compute(net, address, cursor).finally(() => inflight.delete(key))
        if (!running) inflight.set(key, job)
        value = await job
        if (value.status !== 'error') cache.set(key, { at: now(), value })
      }
      return { network: { key: net.key, scope: net.scope }, address, section: 'nfts', generatedAt: new Date(now()).toISOString(), result: value }
    },
  }
}
export type NftService = ReturnType<typeof createNftService>
