import { utf8 } from '@scure/base'
import type { Letter, Profile } from './core.ts'
import { encode, encodeForSigning } from 'ripple-binary-codec'
import { deriveAddress, verify } from 'ripple-keypairs'
import { rlusd } from './trust.ts'
import { amount, scaled, PaymentError } from './payments.ts'
import { history } from './history.ts'
import type { Request } from './transport.ts'

export const periods = [300, 3600, 86400, 604800] as const
export type Invoice = { kind: 'invoice'; unit: 'XRP' | 'RLUSD'; value: string; ttl: number; note: string }
export type DirectPayment = Pick<Invoice, 'unit' | 'value' | 'note'> & { kind: 'payment' }
export type DirectIntent = DirectPayment & { to: string; pin: string }
export type DirectLetter = Letter & { event: DirectPayment; date: number; fee: string }
export const directMemo = '58565031' // XVP1
export type Bill = Letter & { event: Invoice; date: number }
export type Proof = { hash: string; ledger: number; date: number; fee: string }
export type InvoiceIntent = { kind: 'invoice'; ref: string }
type Hash = (blob: string) => string
const id = (x: unknown): x is string => typeof x === 'string' && /^[A-F0-9]{64}$/.test(x)
const positive = (v: unknown) => Number.isSafeInteger(v) && Number(v) > 0
export const rippleNow = () => Math.floor(Date.now() / 1000) - 946684800
function validateTerms(v: Invoice | DirectPayment) {
  if (
    !['XRP', 'RLUSD'].includes(v.unit) ||
    typeof v.value !== 'string' ||
    !/^(0|[1-9]\d{0,11})(\.\d{0,5}[1-9])?$/.test(v.value) ||
    typeof v.note !== 'string' ||
    v.note.length > 80 ||
    v.note !== v.note.trim() ||
    /[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028-\u202e\ufeff\u2066-\u2069]/.test(v.note)
  )
    throw Error('Invalid invoice')
  amount(v.value, v.unit === 'RLUSD')
}
export function directPayload(v: DirectPayment, sequence: number) {
  validateTerms(v)
  if (!positive(sequence) || sequence > 0xffffffff) throw Error('Sequence')
  const text = JSON.stringify(['payment', v.unit, v.value, v.note, sequence])
  return text + ' '.repeat(640 - utf8.decode(text).length)
}
export function isDirect(x: Letter): x is DirectLetter {
  return x.event?.kind === 'payment' && id(x.hash) && positive(x.ledger) && positive(x.date) && !!x.fee
}
export function invoicePayload(v: Invoice) {
  validateTerms(v)
  // Keep the exact signed terms of one-minute requests in existing histories.
  if (v.ttl !== 60 && !(periods as readonly number[]).includes(v.ttl)) throw Error('Invalid duration')
  return JSON.stringify(['invoice', v.unit, v.value, v.ttl, v.note])
}
export function isBill(x: Letter): x is Bill {
  if (x.event?.kind !== 'invoice' || !id(x.hash) || !positive(x.ledger) || !positive(x.date)) return false
  try {
    invoicePayload(x.event)
    return true
  } catch {
    return false
  }
}
export function bill(p: Profile, ref: string) {
  const x = p.letters?.find((l) => l.hash === ref)
  if (p.mainnet || !x || !isBill(x) || x.from === x.to || ![x.from, x.to].includes(p.account))
    throw new PaymentError('payInvalid')
  return x
}
export function invoiceState(p: Profile, x: Bill, now = rippleNow()) {
  const proof = p.settled?.[x.hash],
    until = x.date + x.event.ttl
  if (proof) return proof.date >= until ? 'billLate' : 'billPaid'
  if (p.paymentJob?.invoice === x.hash) return 'billProcessing'
  if (now >= until) return 'billExpired'
  if (p.failedInvoice === x.hash) return 'billFailed'
  return 'billDue'
}
function exact(value: any, event: Invoice | DirectPayment) {
  if (event.unit === 'XRP') return value === amount(event.value)
  return (
    value?.issuer === rlusd.issuer &&
    value.currency === rlusd.currency &&
    typeof value.value === 'string' &&
    scaled(value.value) === scaled(event.value)
  )
}
// A receipt must match the exact request, the reverse route, the payment
// signature, and the validated amount actually delivered. Never trust the label.
export function proofFor(x: Bill, r: any, upper: number, hash: Hash): Proof | undefined {
  if (r?.tx_json?.InvoiceID !== x.hash || r.ledger_index <= x.ledger || r.tx_json.date < x.date) return
  return paymentProof(x.event, x.to, x.from, r, upper, hash)
}
export function paymentProof(
  event: Invoice | DirectPayment,
  from: string,
  to: string,
  r: any,
  upper: number,
  hash: Hash
): Proof | undefined {
  try {
    const tx = r?.tx_json,
      m = r?.meta
    if (
      r?.validated !== true ||
      !positive(r.ledger_index) ||
      r.ledger_index > upper ||
      !id(r.hash) ||
      m?.TransactionResult !== 'tesSUCCESS' ||
      tx?.TransactionType !== 'Payment' ||
      (event.kind === 'payment' && tx.InvoiceID !== undefined) ||
      tx.Account !== from ||
      tx.Destination !== to ||
      !positive(tx.date) ||
      (tx.Flags !== undefined && tx.Flags !== 0 && tx.Flags !== 0x80000000) ||
      tx.Paths !== undefined ||
      tx.DeliverMin !== undefined ||
      tx.DestinationTag !== undefined ||
      !/^[0-9]{1,17}$/.test(tx.Fee) ||
      typeof tx.Fee !== 'string' ||
      !exact(m.delivered_amount, event) ||
      !exact(tx.DeliverMax ?? tx.Amount, event) ||
      (tx.Amount !== undefined && !exact(tx.Amount, event)) ||
      (tx.SendMax !== undefined && (event.unit === 'XRP' || !exact(tx.SendMax, event)))
    )
      return
    const { DeliverMax, TxnSignature, ...fields } = tx
    const unsigned = { ...fields, Amount: DeliverMax ?? tx.Amount }
    if (
      hash(encode({ ...unsigned, TxnSignature })) !== r.hash ||
      deriveAddress(tx.SigningPubKey) !== tx.Account ||
      !verify(encodeForSigning(unsigned), TxnSignature, tx.SigningPubKey)
    )
      return
    return { hash: r.hash, ledger: r.ledger_index, date: tx.date, fee: tx.Fee }
  } catch {
    return
  }
}
export function recordPayments(p: Profile, rows: any[], upper: number, hash: Hash) {
  if (p.mainnet) return p
  let next = p
  for (const row of rows) {
    const ref = row?.tx_json?.InvoiceID
    if (!id(ref)) continue
    const x = p.letters?.find((l) => l.hash === ref)
    if (!x || !isBill(x) || ![x.from, x.to].includes(p.account)) continue
    const proof = proofFor(x, row, upper, hash)
    if (proof && (!next.settled?.[ref] || next.settled[ref].ledger > proof.ledger))
      next = { ...next, settled: { ...next.settled, [ref]: proof } }
  }
  return next
}
// Before payment, reconstruct the original signed request and screen all
// validated pages up to this snapshot. Incomplete coverage cannot authorize a debit.
export async function reconcileInvoice(
  call: Request,
  p: Profile,
  ref: string,
  high: number,
  hash: Hash,
  accept: (p: Profile, row: any, upper: number) => Letter | undefined
) {
  const x = bill(p, ref)
  if (high < x.ledger) throw new PaymentError('billUnknown')
  let highWater = high,
    found = false,
    next = p
  for (let page = 0; page < 12; page++) {
    const batch = await history(call, p, { low: x.ledger, high: highWater }, 'rebuild', () => true)
    for (const row of batch.rows) {
      if (row.hash !== ref) continue
      const source = accept(p, row, high)
      if (
        !source ||
        !isBill(source) ||
        source.from !== x.from ||
        source.to !== x.to ||
        source.date !== x.date ||
        source.ledger !== x.ledger ||
        invoicePayload(source.event) !== invoicePayload(x.event)
      )
        throw new PaymentError('billUnknown')
      found = true
    }
    next = recordPayments(next, batch.rows, high, hash)
    if (!batch.more && found) return next
    if (!batch.more || batch.coverage.low <= x.ledger || batch.coverage.low > highWater) break
    highWater = batch.coverage.low - 1
  }
  throw new PaymentError('billUnknown')
}
export async function requireTime(call: Request, x: Bill, height: number) {
  const row = await call('ledger', { ledger_index: height, transactions: false, expand: false })
  const close = row?.ledger?.close_time
  if (
    row?.validated !== true ||
    row.ledger_index !== height ||
    !positive(close) ||
    close < x.date ||
    Math.abs(rippleNow() - close) > 60
  )
    throw new PaymentError('billUnknown')
  if (Math.max(close, rippleNow()) >= x.date + x.event.ttl) throw new PaymentError('billExpired')
}
