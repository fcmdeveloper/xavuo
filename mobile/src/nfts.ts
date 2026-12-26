import { base64, hex, utf8 } from '@scure/base'
import { isValidClassicAddress } from 'ripple-address-codec'
import type { Request } from './transport.ts'
import type { Realm } from './realms.ts'
import { ipfsPath } from './ipfs.ts'
export const gnocchito = 'rGmuwUhyPihWn39vTBYhqZ8VjEppoasgtV'
export const quorumGallery = 'rfrn8qHd6qrYXokM1du4vEFF8qUin9kirE'
export type Source = 'p' | 'g' | 'w'
type AvatarRef =
  | { source: 'p' | 'g'; id: string }
  | { source: 'w'; id: string; address: string; network: Realm }

// Existing p/g references stay byte-identical. An external avatar carries its original
// holder and network so a contact can resolve it without receiving the user's watch list.
export function parseNFT(ref: unknown): AvatarRef | undefined {
  if (typeof ref !== 'string' || ref.length > 102) return
  if (/^[pg][A-F0-9]{64}$/.test(ref)) return { source: ref[0] === 'p' ? 'p' : 'g', id: ref.slice(1) }
  const match = /^w([TM])(r[1-9A-HJ-NP-Za-km-z]{24,34}):([A-F0-9]{64})$/.exec(ref)
  if (match && isValidClassicAddress(match[2]))
    return { source: 'w', network: match[1] === 'T' ? 'Testnet' : 'Mainnet', address: match[2], id: match[3] }
}

export function avatarRef(source: Source, id: string, address: string, network: Realm) {
  const ref = source === 'w' ? 'w' + network[0] + address + ':' + id : source + id
  if (!validNFT(ref)) throw Error('Invalid avatar')
  return ref
}

export function publicAvatarId(ref?: string) {
  const parsed = parseNFT(ref)
  return parsed && parsed.source !== 'w' ? parsed.id : undefined
}

export function sourceAccount(account: string, source: Source, network: Realm) {
  if (source === 'p' || source === 'w') return account
  if (source === 'g' && network === 'Mainnet') return gnocchito
  throw Error('Inactive gallery')
}
export async function avatarTokens(
  call: Request,
  ledger: number,
  account: string,
  source: Source,
  network: Realm
) {
  const list = await readNFTs(call, sourceAccount(account, source, network), ledger)
  return source !== 'g' ? list : list.filter((x) => x.issuer === gnocchito && x.taxon === 1)
}
export type Collection = [issuer: string, taxon: number]
export function validCollection(v: unknown): v is Collection {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === 'string' &&
    isValidClassicAddress(v[0]) &&
    Number.isInteger(v[1]) &&
    v[1] >= 0 &&
    v[1] <= 0xffffffff
  )
}
export function collection(issuer: string, taxon: string): Collection {
  const value = [issuer.trim(), Number(taxon)]
  if (!/^(0|[1-9][0-9]{0,9})$/.test(taxon) || !validCollection(value)) throw Error('Invalid collection')
  return value
}
export type Token = { taxon?: number; id: string; issuer: string; image?: string; ipfs?: string }
export const validNFT = (ref: unknown): ref is string => !!parseNFT(ref)
export function nftOwner(account: string, ref: string, network: Realm = 'Testnet') {
  const parsed = parseNFT(ref)
  if (!parsed) throw Error('Invalid NFT')
  if (parsed.source === 'w') {
    if (parsed.network !== network) throw Error('Inactive network')
    return parsed.address
  }
  return sourceAccount(account, parsed.source, network)
}
// No remote URI resolution. Accept only small inline, static PNG thumbnails.
export function thumbnail(uri: unknown) {
  if (typeof uri !== 'string' || !uri || uri.length > 512) return
  try {
    const value = utf8.encode(hex.decode(uri.toLowerCase()))
    if (!value.startsWith('data:image/png;base64,')) return
    const b = base64.decode(value.slice(22))
    if (hex.encode(b.slice(0, 16)) !== '89504e470d0a1a0a0000000d49484452') return
    const v = new DataView(b.buffer, b.byteOffset, b.length)
    if ([16, 20].some((i) => !v.getUint32(i) || v.getUint32(i) > 256)) return
    let end = 8,
      data = false
    while (end < b.length) {
      const len = v.getUint32(end),
        tag = String.fromCharCode(...b.slice(end + 4, end + 8))
      if (!['IHDR', 'IDAT', 'IEND', 'PLTE', 'tRNS'].includes(tag) || (tag === 'IHDR' && end !== 8)) return
      end += 12 + len
      if (tag === 'IDAT') data = true
      if (tag === 'IEND' && data && len === 0 && end === b.length) return value
    }
  } catch {}
}
export async function readNFTs(call: Request, address: string, ledger: number) {
  if (!isValidClassicAddress(address) || !Number.isSafeInteger(ledger) || ledger <= 0)
    throw Error('NFT source')
  const tokens = new Map<string, Token>(),
    seen = new Set<string>()
  let marker: unknown
  do {
    const r = await call('account_nfts', {
      account: address,
      ledger_index: ledger,
      limit: 100,
      ...(marker == null ? {} : { marker }),
    })
    if (
      r?.validated !== true ||
      r.account !== address ||
      r.ledger_index !== ledger ||
      !Array.isArray(r.account_nfts) ||
      r.account_nfts.length > 400
    )
      throw Error('NFT page')
    for (const x of r.account_nfts) {
      if (typeof x.NFTokenID !== 'string' || !validNFT('p' + x.NFTokenID) || !isValidClassicAddress(x.Issuer))
        throw Error('NFT')
      tokens.set(x.NFTokenID, {
        id: x.NFTokenID,
        issuer: x.Issuer,
        taxon: x.NFTokenTaxon,
        image: thumbnail(x.URI),
        ipfs:
          typeof x.URI === 'string' && /^[a-fA-F0-9]{2,512}$/.test(x.URI) && x.URI.length % 2 === 0
            ? ipfsPath(utf8.encode(hex.decode(x.URI.toLowerCase())))
            : undefined,
      })
    }
    marker = r.marker
    if (marker != null) {
      const key = JSON.stringify(marker)
      if (seen.has(key) || !r.account_nfts.length || seen.size >= 100) throw Error('NFT cursor')
      seen.add(key)
    }
  } while (marker != null)
  return [...tokens.values()]
}

export class CollectionError extends Error {}
// Never use cached avatar data as an access decision. Use a single validated
// snapshot per check, including every page and every queried participant.
export async function requireCollection(call: Request, ledger: number, gate: Collection, people: string[]) {
  if (!validCollection(gate) || !people.length) throw new CollectionError()
  for (const account of new Set(people)) {
    const tokens = await readNFTs(call, account, ledger)
    if (!tokens.some((x) => x.issuer === gate[0] && x.taxon === gate[1])) throw new CollectionError()
  }
}
