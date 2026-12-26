import { type Client, type AccountTxTransaction, isValidClassicAddress } from 'xrpl'
import { covers, withNode } from './network.ts'
import { validatedPayment } from './payment.ts'

export function checkRange(min: number, max: number, start: number, end: number) {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min <= 0 || min > start || max < end) {
    throw new Error('Incomplete search')
  }
}

export async function history(client: Client, hash: string, ranges: string) {
  const { result } = await client.request({command: 'tx', transaction: hash, api_version: 2})
  const expected = validatedPayment(result, hash)
  if (!expected || !isValidClassicAddress(expected.to)) throw new Error('Unconfirmed transaction')
  const end = expected.ledger
  const start = Math.max(1, end - 30)
  const { rows, pages } = await readWindow(client, expected.to, ranges, start, end)
  const matches = rows.filter(row => {
    const payment = validatedPayment(row, hash)
    return payment && payment.ledger === end && payment.from === expected.from &&
      payment.to === expected.to && payment.data === expected.data
  }).length
  if (matches !== 1) throw new Error('Unexpected number of matches')
  return { pages, matches, start, end, memoBytes: expected.data.length / 2 }
}

export async function readWindow(client: Client, account: string, ranges: string, start: number, end: number) {
  if (!covers(ranges, start, end)) throw new Error('Coverage gap')
  const seen = new Set<string>()
  let marker: unknown
  const rows: AccountTxTransaction[] = []
  for (let page = 1; page <= 12; page++) {
    const { result: batch } = await client.request({
      command: 'account_tx', account, api_version: 2,
      ledger_index_min: start, ledger_index_max: end, forward: true,
      limit: 1, ...(marker == null ? {} : { marker }),
    })
    if (batch.account !== account || batch.validated === false) throw new Error('Invalid page')
    checkRange(batch.ledger_index_min, batch.ledger_index_max, start, end)
    if (!Array.isArray(batch.transactions) || rows.length + batch.transactions.length > 64) throw new Error('Row budget')
    for (const row of batch.transactions) {
      if (row.validated !== true || !Number.isSafeInteger(row.ledger_index) ||
          row.ledger_index < start || row.ledger_index > end) throw new Error('Invalid ledger')
      rows.push(row)
    }
    marker = batch.marker
    if (marker == null) return { rows, pages: page }
    const key = JSON.stringify(marker)
    if (seen.has(key)) throw new Error('Repeated marker')
    seen.add(key)
  }
  throw new Error('Page budget exhausted')
}

export async function recover(hash: string) {
  if (!/^[A-F0-9]{64}$/.test(hash)) throw new Error('Invalid transaction hash')
  for (const index of [1, 2, 0]) {
    try {
      const result = await withNode(index, (client, info) => history(client, hash, info.ranges))
      console.log({ node: index, ...result })
      return
    } catch {
      console.warn('No se pudo verificar el intervalo en el nodo', index)
    }
  }
  throw new Error('Incomplete history')
}
