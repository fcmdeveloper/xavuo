import { hex, utf8 } from '@scure/base'
import { encodeAccountID, isValidClassicAddress } from 'ripple-address-codec'
import type { Request } from './transport.ts'
import type { Realm } from './realms.ts'
import type { Profile } from './core.ts'
import { validPersona } from './social.ts'
import { gnocchito, quorumGallery, avatarTokens, readNFTs, type Token } from './nfts.ts'
export const cleared = '0'.repeat(64)
const bytes = (text: string) => hex.encode(utf8.decode(text)).toUpperCase()
const tag = bytes('xavuo/profile/v1')
export type Fields = { name: string; bio: string }
export type PublicIdentity = {
  locator: string
  token?: Token
  fields?: Fields
  sequence: number
  partial?: boolean
  olderThrough?: number
}
export type Changes = { locator?: string; fields?: Fields }
export function locator(value: unknown) {
  if (value == null) return cleared
  if (typeof value !== 'string' || !/^[A-F0-9]{64}$/i.test(value)) throw Error('Invalid locator')
  return value.toUpperCase()
}
export function profileSettings(change: Changes) {
  const fields = change.fields
  if (!fields && !change.locator) throw Error('Empty change')
  if (
    fields &&
    (typeof fields.name !== 'string' ||
      !validPersona({ name: fields.name || '_', bio: fields.bio, avatar: 0 }))
  )
    throw Error('Profile')
  return {
    ...(change.locator !== undefined ? { WalletLocator: locator(change.locator) } : {}),
    ...(fields
      ? { Memos: [{ Memo: { MemoType: tag, MemoData: bytes(JSON.stringify([fields.name, fields.bio])) } }] }
      : {}),
  }
}
export function parseProfile(row: any, address: string, upper: number): Fields | undefined {
  const tx = row?.tx_json,
    m = tx?.Memos?.[0]?.Memo
  if (
    row?.validated !== true ||
    row.meta?.TransactionResult !== 'tesSUCCESS' ||
    !Number.isSafeInteger(row.ledger_index) ||
    row.ledger_index < 1 ||
    row.ledger_index > upper ||
    tx?.TransactionType !== 'AccountSet' ||
    tx.Account !== address ||
    tx.Memos?.length !== 1 ||
    m?.MemoType !== tag ||
    typeof m.MemoData !== 'string' ||
    m.MemoData.length > 1500
  )
    return
  try {
    const [name, bio] = JSON.parse(utf8.encode(hex.decode(m.MemoData.toLowerCase())))
    const fields = { name, bio }
    if (profileSettings({ fields }).Memos?.[0].Memo.MemoData === m.MemoData) return fields
  } catch {}
}
export async function resolvePin(call: Request, ledger: number, account: string, id: string, network: Realm) {
  if (locator(id) === cleared) return
  const owned = (await readNFTs(call, account, ledger)).find((x) => x.id === id)
  if (owned || network !== 'Mainnet') return owned
  const issuer = encodeAccountID(hex.decode(id.slice(8, 48).toLowerCase()))
  if (issuer === gnocchito)
    return (await avatarTokens(call, ledger, account, 'g', network)).find((x) => x.id === id)
  if (issuer === quorumGallery)
    return (await readNFTs(call, quorumGallery, ledger)).find((x) => x.id === id && x.issuer === issuer)
}
export async function readPublic(
  call: Request,
  ledger: number,
  address: string,
  network: Realm,
  previous?: PublicIdentity,
  avatarOnly = false
): Promise<PublicIdentity> {
  if (!isValidClassicAddress(address)) throw Error('Address')
  const r = await call('account_info', { account: address, ledger_index: ledger })
  if (r === null) return { locator: cleared, sequence: 0 }
  if (
    r.validated !== true ||
    r.ledger_index !== ledger ||
    r.account_data?.Account !== address ||
    !Number.isSafeInteger(r.account_data.Sequence)
  )
    throw Error('Invalid account')
  const id = locator(r.account_data.WalletLocator)
  const identity: PublicIdentity = { locator: id, sequence: r.account_data.Sequence }
  if (id !== cleared) identity.token = await resolvePin(call, ledger, address, id, network)
  if (avatarOnly) return identity
  if (previous?.sequence === identity.sequence && !previous.partial)
    return { ...identity, fields: previous.fields }
  // Resume older pages without reusing a server-specific marker. A boundary
  // ledger can span pages, so reread it, and restart on an outgoing change.
  const upper =
    previous?.sequence === identity.sequence && previous.olderThrough
      ? Math.min(ledger, previous.olderThrough)
      : ledger
  let oldest = upper
  let marker: unknown
  for (let i = 0; i < 6; i++) {
    const page = await call('account_tx', {
      account: address,
      ledger_index_min: -1,
      ledger_index_max: upper,
      binary: false,
      forward: false,
      limit: 50,
      ...(marker == null ? {} : { marker }),
    })
    if (
      page?.validated !== true ||
      page.account !== address ||
      page.ledger_index_max !== upper ||
      !Array.isArray(page.transactions) ||
      page.transactions.length > 200
    )
      throw Error('Profile history')
    for (const tx of page.transactions) {
      if (Number.isSafeInteger(tx?.ledger_index) && tx.ledger_index > 0)
        oldest = Math.min(oldest, tx.ledger_index)
      const fields = parseProfile(tx, address, upper)
      if (fields) return { ...identity, fields }
    }
    marker = page.marker
    if (marker == null) return identity
  }
  return { ...identity, partial: true, olderThrough: oldest }
}
export async function publicStatus(call: Request, p: Profile, ledger: number, low: number) {
  const job = p.publicJob
  if (!job) throw Error('Missing receipt')
  const row = await call('tx', { transaction: job.hash, binary: false })
  if (row === null && ledger > job.last && low <= job.last - 12) return 'expired'
  if (row?.validated !== true) return 'pending'
  if (
    row.hash !== job.hash ||
    !Number.isSafeInteger(row.ledger_index) ||
    row.ledger_index > job.last ||
    row.ledger_index <= job.last - 12 ||
    row.tx_json?.TransactionType !== 'AccountSet' ||
    row.tx_json.Account !== p.account ||
    row.tx_json.Sequence !== job.sequence
  )
    throw Error('Wrong transaction')
  if (row.meta?.TransactionResult === 'tesSUCCESS') return 'synced'
  if (/^tec[A-Z_]+$/.test(row.meta?.TransactionResult)) return 'failed'
  return 'pending'
}
