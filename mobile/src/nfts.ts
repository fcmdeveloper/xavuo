import { base64, hex, utf8 } from '@scure/base'
import { isValidClassicAddress } from 'ripple-address-codec'
import type { Request } from './transport.ts'
export const gallery: string = ''
export type Token = { id: string; issuer: string; image?: string }
export const validNFT = (ref: unknown): ref is string =>
  typeof ref === 'string' && /^[pg][A-F0-9]{64}$/.test(ref)
export function nftOwner(account: string, ref: string) {
  if (!validNFT(ref)) throw Error('Invalid NFT')
  return ref[0] === 'g' ? gallery : account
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
      tokens.set(x.NFTokenID, { id: x.NFTokenID, issuer: x.Issuer, image: thumbnail(x.URI) })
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
