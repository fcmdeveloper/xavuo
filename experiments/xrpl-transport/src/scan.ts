import { type Client, isValidClassicAddress } from 'xrpl'
import { assemble } from './frames.ts'
import { readWindow } from './history.ts'
import { validatedPayment } from './payment.ts'
import { withNode } from './network.ts'

export async function scan(client: Client, ranges: string, hash: string, end: number, verifySender = false) {
  const { result } = await client.request({command: 'tx', transaction: hash, api_version: 2})
  const anchor = validatedPayment(result, hash, 1019)
  if (!anchor || !isValidClassicAddress(anchor.to) || !Number.isSafeInteger(anchor.sequence) ||
      end < anchor.ledger || end > anchor.ledger + 128) throw new Error('Invalid anchor')
  const start = Math.max(1, anchor.ledger - 12)
  const { rows, pages } = await readWindow(client, anchor.to, ranges, start, end)
  const frames: Buffer[] = []
  const hashes = new Set<string>()
  const slots = new Map<number, string>()
  for (const row of rows) {
    const tx = row.tx_json
    if (tx?.TransactionType !== 'Payment' || tx.Account !== anchor.from || tx.Destination !== anchor.to) continue
    const data = tx.Memos?.[0]?.Memo?.MemoData
    if (typeof data !== 'string' || data.slice(2, 34).toUpperCase() !== anchor.data.slice(2, 34).toUpperCase()) continue
    if (!row.hash || !/^[0-9A-F]{64}$/.test(row.hash)) throw new Error('Invalid hash')
    const payment = validatedPayment(row, row.hash, data.length / 2)
    if (!payment || data.length % 2) throw new Error('Invalid payment')
    const frame = Buffer.from(data, 'hex')
    const slot = frame[17]
    if (slots.has(slot) && slots.get(slot) !== row.hash) throw new Error('Duplicate payment')
    if (slot === 0 && (row.hash !== hash || data !== anchor.data || payment.ledger !== anchor.ledger)) {
      throw new Error('Anchor mismatch')
    }
    if (payment.sequence !== anchor.sequence! + slot) throw new Error('Unexpected sequence')
    slots.set(slot, row.hash)
    hashes.add(row.hash)
    frames.push(frame)
  }
  const payload = assemble(frames)
  if (!hashes.has(hash) || hashes.size !== 2) throw new Error('Incomplete trial')
  if (verifySender) {
    const sender = await readWindow(client, anchor.from, ranges, start, end)
    const outgoing = new Set(sender.rows.filter(row => row.tx_json?.Account === anchor.from).map(row => row.hash))
    if (outgoing.size !== hashes.size || [...hashes].some(h => !outgoing.has(h))) {
      throw new Error('Sender history mismatch')
    }
  }
  return { start, end, pages, payments: hashes.size, hashes: [...hashes].sort(),
    bytes: payload.length, digest: anchor.data.slice(38, 102) }
}

export async function restore(hash: string, end: number, compare = false) {
  if (!/^[0-9A-F]{64}$/.test(hash) || !Number.isSafeInteger(end) || end < 1) throw new Error('Invalid arguments')
  if (compare) {
    const reports = await Promise.all([0, 1, 2].map(node =>
      withNode(node, (client, info) => scan(client, info.ranges, hash, end, true))))
    const first = reports[0]
    if (reports.some(r => r.digest !== first.digest || r.start !== first.start ||
        r.hashes.join() !== first.hashes.join())) throw new Error('Inconsistent nodes')
    console.log({ ...first, pages: reports.map(r => r.pages), verifiedSenders: reports.length })
    return first
  }
  for (const node of [1, 2, 0]) {
    try {
      const report = await withNode(node, (client, info) => scan(client, info.ranges, hash, end))
      console.log({ node, ...report })
      return report
    } catch (error) {
      const reason = error instanceof Error && [
        'Missing fragment', 'Duplicate payment', 'Digest mismatch', 'Invalid fragment',
        'Coverage gap', 'Incomplete search', 'Repeated marker', 'Page budget exhausted',
      ].includes(error.message) ? error.message : 'Unconfirmed'
      console.warn('Intervalo sin confirmar en nodo', node, reason)
    }
  }
  throw new Error('Incomplete history')
}
