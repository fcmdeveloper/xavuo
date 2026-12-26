import { paymentProof } from './invoices.ts'
import { encode } from 'ripple-binary-codec'
import type { Letter } from './core.ts'
import { hash, network, type Request, type Active } from './transport.ts'
import type { Range } from './history.ts'
import { xrp } from './wallet.ts'
import { nodes } from './core.ts'

export type Cursor = { range: Range; marker: unknown; endpoint: string; address: string }
export type Activity = {
  hash: string
  ledger: number
  index: number
  date?: number
  result: string
  type: string
  from: string
  to?: string
  direction: 'incomingTx' | 'outgoingTx' | 'otherTx'
  fee: string
  delivered?: string
  memos: { MemoData?: string; MemoType?: string; MemoFormat?: string }[]
  raw: object
}
const uint = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0
const drops = (v: unknown) => typeof v === 'string' && /^(0|[1-9][0-9]{0,17})$/.test(v)
function delivered(v: any) {
  if (drops(v)) return xrp(BigInt(v))
  if (typeof v?.value === 'string' && typeof v.currency === 'string') return v.value + ' ' + v.currency
}
function parse(r: any, address: string, range: Range): Activity {
  const tx = r?.tx_json,
    meta = r?.meta
  if (
    r?.validated !== true ||
    typeof r.hash !== 'string' ||
    !/^[A-F0-9]{64}$/.test(r.hash) ||
    !uint(r.ledger_index) ||
    r.ledger_index < range.low ||
    r.ledger_index > range.high ||
    !uint(meta?.TransactionIndex) ||
    typeof meta.TransactionResult !== 'string' ||
    typeof tx?.Account !== 'string' ||
    typeof tx.TransactionType !== 'string' ||
    !drops(tx.Fee) ||
    (tx.Destination !== undefined && typeof tx.Destination !== 'string')
  )
    throw Error('Activity')
  const memos = (tx.Memos ?? []).map(({ Memo }: any) => {
    if (!Memo || typeof Memo !== 'object') throw Error('Memo')
    for (const field of [Memo.MemoData, Memo.MemoType, Memo.MemoFormat])
      if (field !== undefined && (typeof field !== 'string' || !/^(?:[a-fA-F0-9]{2})*$/.test(field)))
        throw Error('Memo')
    return Memo
  })
  const date = uint(tx.date) ? (946684800 + tx.date) * 1000 : Date.parse(r.close_time_iso)
  return {
    hash: r.hash,
    ledger: r.ledger_index,
    index: meta.TransactionIndex,
    date: Number.isFinite(date) ? date : undefined,
    result: meta.TransactionResult,
    type: tx.TransactionType,
    from: tx.Account,
    to: tx.Destination,
    direction: tx.Account === address ? 'outgoingTx' : tx.Destination === address ? 'incomingTx' : 'otherTx',
    fee: tx.Fee,
    delivered: meta.TransactionResult === 'tesSUCCESS' ? delivered(meta.delivered_amount) : undefined,
    memos,
    raw: r,
  }
}
export async function activityPage(
  call: Request,
  address: string,
  available: Range,
  endpoint: string,
  cursor?: Cursor
) {
  const range = cursor?.range ?? available
  if (
    !nodes.some((n) => n === endpoint) ||
    (cursor && (cursor.endpoint !== endpoint || cursor.address !== address)) ||
    available.low > range.low ||
    available.high < range.high
  )
    throw Error('History changed')
  const r = await call('account_tx', {
    account: address,
    ledger_index_min: range.low,
    ledger_index_max: range.high,
    binary: false,
    forward: false,
    limit: 25,
    ...(cursor ? { marker: cursor.marker } : {}),
  })
  if (
    r?.account !== address ||
    r.validated !== true ||
    r.ledger_index_min !== range.low ||
    r.ledger_index_max !== range.high ||
    !Array.isArray(r.transactions) ||
    r.transactions.length > 400
  )
    throw Error('History range')
  const rows: Activity[] = r.transactions.map((row: unknown) => parse(row, address, range))
  const marker = r.marker
  if (marker != null && cursor && JSON.stringify(marker) === JSON.stringify(cursor.marker))
    throw Error('Repeated cursor')
  return { range, rows, cursor: marker == null ? undefined : { address, range, endpoint, marker } }
}
export function activity(address: string, active: Active, cursor?: Cursor) {
  return network(
    active,
    (call, _, range, endpoint) => activityPage(call, address, range, endpoint, cursor),
    true,
    cursor?.endpoint
  )
}
export function combineActivity(previous: Activity[], rows: Activity[]) {
  return [...new Map([...previous, ...rows].map((item) => [item.hash, item])).values()].sort(
    (a, b) => b.ledger - a.ledger || b.index - a.index
  )
}

export async function messageActivity(call: Request, account: string, letter: Letter) {
  const r = await call('tx', { transaction: letter.hash, binary: false })
  const item = parse(r, account, { low: letter.ledger, high: letter.ledger })
  const { DeliverMax, ...tx } = r.tx_json
  if (
    item.hash !== letter.hash ||
    item.from !== letter.from ||
    item.to !== letter.to ||
    item.type !== 'Payment' ||
    item.result !== 'tesSUCCESS' ||
    (letter.event?.kind === 'payment'
      ? !paymentProof(letter.event, letter.from, letter.to, r, letter.ledger, hash)
      : r.meta.delivered_amount !== '1') ||
    (account !== item.from && account !== item.to) ||
    hash(encode({ ...tx, Amount: DeliverMax ?? tx.Amount })) !== letter.hash
  )
    throw Error('Unmatched transaction')
  return item
}
export function loadMessageActivity(account: string, letter: Letter, active: Active) {
  return network(active, (call) => messageActivity(call, account, letter), true)
}
