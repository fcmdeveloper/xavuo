import { type Client, isValidClassicAddress } from 'xrpl'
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
  if (!covers(ranges, start, end)) throw new Error('Coverage gap')
  const seen = new Set<string>()
  let marker: unknown
  let matches = 0
  for (let page = 1; page <= 12; page++) {
    const { result: batch } = await client.request({
      command: 'account_tx', account: expected.to, api_version: 2,
      ledger_index_min: start, ledger_index_max: end, forward: true,
      limit: 1, ...(marker == null ? {} : { marker }),
    })
    if (batch.account !== expected.to || batch.validated === false) throw new Error('Invalid page')
    checkRange(batch.ledger_index_min, batch.ledger_index_max, start, end)
    for (const row of batch.transactions) {
      const payment = validatedPayment(row, hash)
      if (payment && payment.ledger === end && payment.from === expected.from &&
          payment.to === expected.to && payment.data === expected.data) matches++
    }
    marker = batch.marker
    if (marker == null) {
      if (matches !== 1) throw new Error('Unexpected number of matches')
      return { pages: page, matches, start, end, memoBytes: expected.data.length / 2 }
    }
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
