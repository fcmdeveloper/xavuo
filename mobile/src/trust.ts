import { financialKey } from './core.ts'
import { base64, hex, utf8 } from '@scure/base'
import { encode, encodeForSigning } from 'ripple-binary-codec'
import { deriveAddress, deriveKeypair, generateSeed, sign } from 'ripple-keypairs'
import { isValidClassicAddress } from 'ripple-address-codec'
import type { Profile } from './core.ts'
import { network, hash, type Save, type Active, type Request } from './transport.ts'

// Ripple's XRPL Testnet issue. A currency code alone is not an asset identity.
export const rlusd = {
  issuer: 'rpcFL7MzZvGYFCihoUx9nrhhgAp4nSDdvG',
  currency: '524C555344000000000000000000000000000000',
} as const
export type Line = {
  account: string
  currency: string
  balance: string
  limit: string
  freeze?: boolean
  freeze_peer?: boolean
  no_ripple?: boolean
}
export type Limit = { issuer: string; currency: string; value: string }
export type TrustJob = { hash: string; last: number; sequence: number; limit: Limit }
export type Quote = {
  limit: Limit
  account: string
  sequence: number
  ledger: number
  fee: string
  reserve: string
}
const integer = (n: unknown): n is number =>
  Number.isSafeInteger(n) && Number(n) > 0 && Number(n) <= 0xffffffff
const drops = (v: unknown) =>
  /^(0|[1-9][0-9]{0,17})$/.test(String(v)) && (typeof v === 'string' || Number.isSafeInteger(v))
const cost = (fee: string) => typeof fee === 'string' && /^(?:[1-9][0-9]?|100)$/.test(fee)
export function currencyName(value: string) {
  if (!/^[A-F0-9]{40}$/.test(value)) return value
  try {
    const s = utf8.encode(hex.decode(value)).replace(/\0+$/, '')
    if (/^[A-Za-z0-9]{3,20}$/.test(s) && hex.encode(utf8.decode(s)).toUpperCase().padEnd(40, '0') === value)
      return s
  } catch {}
  return value
}
export function trustLimit(account: string, issuer: string, symbol: string, value: string): Limit {
  const currency =
    symbol.length === 3 ? symbol : hex.encode(utf8.decode(symbol)).toUpperCase().padEnd(40, '0')
  if (
    !isValidClassicAddress(account) ||
    !isValidClassicAddress(issuer) ||
    issuer === account ||
    !/^[A-Z0-9]{3,20}$/.test(symbol) ||
    symbol === 'XRP' ||
    (symbol === 'RLUSD' && issuer !== rlusd.issuer) ||
    !/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,6})?$/.test(value) ||
    !/[1-9]/.test(value) ||
    value.replace('.', '').length > 15
  )
    throw Error('Limit')
  return { issuer, currency, value }
}

export async function readLines(call: Request, address: string, ledger: number, peer?: string) {
  const lines: Line[] = []
  const seen = new Set<string>()
  let marker: unknown
  do {
    const r = await call('account_lines', {
      account: address,
      ledger_index: ledger,
      limit: 200,
      ...(peer ? { peer } : {}),
      ...(marker != null ? { marker } : {}),
    })
    if (
      !r?.validated ||
      r.validated !== true ||
      r.ledger_index !== ledger ||
      r.account !== address ||
      !Array.isArray(r.lines) ||
      r.lines.length > 400
    )
      throw Error('Lines')
    for (const l of r.lines) {
      if (
        !isValidClassicAddress(l.account) ||
        (peer && l.account !== peer) ||
        typeof l.currency !== 'string' ||
        typeof l.balance !== 'string' ||
        typeof l.limit !== 'string'
      )
        throw Error('Line')
      lines.push(l)
    }
    marker = r.marker
    if (marker != null) {
      const k = JSON.stringify(marker)
      if (seen.has(k) || !r.lines.length) throw Error('Marker')
      seen.add(k)
    }
  } while (marker != null)
  return lines
}
export const trustLines = (account: string, active: Active) =>
  network(active, (call, n) => readLines(call, account, n), true)
export async function quoteLine(call: Request, address: string, limit: Limit, min: number): Promise<Quote> {
  const state = (await call('server_state')).state?.validated_ledger
  if (!integer(state?.seq) || state.seq < min || !drops(state.reserve_inc) || !drops(state.reserve_base))
    throw Error('Reserve')
  const ledger = state.seq
  const info = async (account: string) => {
    const result = await call('account_info', { account, ledger_index: ledger })
    if (
      result?.validated !== true ||
      result.ledger_index !== ledger ||
      result.account_data?.Account !== account
    )
      throw Error('Account')
    return result.account_data
  }
  const own = await info(address)
  await info(limit.issuer)
  const lines = await readLines(call, address, ledger, limit.issuer)
  if (lines.some((l) => l.currency === limit.currency)) throw Error('Exists')
  const fee = (await call('fee')).drops?.open_ledger_fee
  if (
    !cost(fee) ||
    !integer(own.Sequence) ||
    !drops(own.Balance) ||
    !Number.isSafeInteger(own.OwnerCount) ||
    own.OwnerCount < 0
  )
    throw Error('Fee')
  const reserve = BigInt(state.reserve_inc)
  const needed = BigInt(state.reserve_base) + BigInt(own.OwnerCount + 1) * reserve + BigInt(fee)
  if (BigInt(own.Balance) < needed) throw Error('Reserve')
  return { account: address, limit, fee, ledger, sequence: own.Sequence, reserve: String(reserve) }
}
export function prepareLine(p: Profile, q: Quote) {
  if (
    !financialKey(p) ||
    p.paymentJob ||
    p.publicJob ||
    p.trustJob ||
    p.pending ||
    p.vaultJob ||
    p.groupQueue?.length ||
    p.account !== q.account ||
    !cost(q.fee) ||
    !integer(q.sequence) ||
    !integer(q.ledger) ||
    !integer(q.ledger + 12)
  )
    throw Error('Queue')
  const { issuer, currency, value } = q.limit
  const limit = trustLimit(p.account, issuer, currencyName(currency), value)
  if (limit.currency !== currency) throw Error('Issue')
  const seed = base64.decode(financialKey(p)!)
  try {
    const pair = deriveKeypair(generateSeed({ entropy: seed, algorithm: 'ed25519' }))
    if (deriveAddress(pair.publicKey) !== p.account) throw Error('Identity')
    const last = q.ledger + 12
    const tx = {
      TransactionType: 'TrustSet',
      Account: p.account,
      Flags: 0x00020000,
      LimitAmount: limit,
      Sequence: q.sequence,
      LastLedgerSequence: last,
      Fee: q.fee,
      SigningPubKey: pair.publicKey,
    }
    const blob = encode({ ...tx, TxnSignature: sign(encodeForSigning(tx), pair.privateKey) })
    return { blob, job: { hash: hash(blob), sequence: q.sequence, last, limit } }
  } finally {
    seed.fill(0)
  }
}
export async function openLine(p: Profile, review: Quote, active: Active, save: Save) {
  if (p.mainnet) throw Error('Testnet only')
  return network(active, async (call, n) => {
    const q = await quoteLine(call, p.account, review.limit, n)
    if (
      !active() ||
      review.account !== p.account ||
      review.sequence !== q.sequence ||
      q.ledger < review.ledger ||
      q.ledger > review.ledger + 12 ||
      q.fee !== review.fee ||
      q.reserve !== review.reserve
    )
      throw Error('Review expired')
    const { blob, job } = prepareLine(p, q)
    const next = { ...p, trustJob: job }
    await save(next)
    if (!active()) throw Error('Locked')
    try {
      await call('submit', { tx_blob: blob, fail_hard: true })
    } catch {}
    return next
  })
}
export async function checkLine(call: Request, p: Profile, ledger: number, low: number) {
  const job = p.trustJob
  if (!job) throw Error()
  const record = await call('tx', { transaction: job.hash, binary: false })
  if (
    record?.validated === true &&
    record.hash === job.hash &&
    integer(record.ledger_index) &&
    record.ledger_index <= ledger &&
    record.ledger_index <= job.last
  ) {
    const tx = record.tx_json
    if (
      tx?.TransactionType !== 'TrustSet' ||
      tx.Account !== p.account ||
      tx.Sequence !== job.sequence ||
      hash(encode(tx)) !== job.hash
    )
      throw Error('Mismatch')
    if (record.meta?.TransactionResult === 'tesSUCCESS') return 'valid' as const
    if (/^tec[A-Z_]+$/.test(record.meta?.TransactionResult)) return 'failed' as const
  }
  if (record === null && ledger > job.last && low <= job.last - 12) return 'expired' as const
  return 'pending' as const
}
