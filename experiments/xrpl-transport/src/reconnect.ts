import { setTimeout as delay } from 'node:timers/promises'
import type { Client, LedgerStream } from 'xrpl'
import { readWindow } from './history.ts'
import { validatedPayment, validityLedgers } from './payment.ts'
import { checkNetwork, status, withNode } from './network.ts'
import type { Outbox } from './outbox.ts'

// Subscribe before selecting the historical upper bound. A notification only
// wakes the reader. Completion always requires a validated history record.
export async function subscribe(client: Client, account: string) {
  await client.request({ command: 'subscribe', streams: ['ledger'], accounts: [account] })
}

export function nextClose(client: Client) {
  return new Promise<number>((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off('ledgerClosed', closed)
      reject(new Error('No ledger close'))
    }, 15000)
    function closed(event: LedgerStream) {
      clearTimeout(timer)
      client.off('ledgerClosed', closed)
      try {
        if (event.network_id != null) checkNetwork(event.network_id)
        if (!Number.isSafeInteger(event.ledger_index)) throw new Error('Invalid index')
        resolve(event.ledger_index)
      } catch (err) { reject(err) }
    }
    client.on('ledgerClosed', closed)
  })
}

export async function catchUp(client: Client, box: Outbox, id: string, ranges: string, tip: number, audit = false) {
  const item = box.get(id)
  if (audit) {
    if (item.state !== 'confirmed' || tip <= item.expiry) throw new Error('Audit requires final history')
  } else if (item.state !== 'uncertain') throw new Error('No pending submission')
  const start = audit ? item.expiry - validityLedgers + 1 : item.cursor + 1
  const end = Math.min(tip, item.expiry)
  const incoming = await readWindow(client, item.recipient, ranges, start, end)
  const outgoing = await readWindow(client, item.sender, ranges, start, end)
  // The original 64-byte fixture expects a single payment. A rotation batch
  // shares both accounts, so scope the check to the signed sequence and Memo.
  const bytes = item.memo.length / 2
  function relevant(row: (typeof outgoing.rows)[number]) {
    const tx = row.tx_json
    return tx?.Account === item.sender && (bytes === 64 || tx.Sequence === item.seq ||
      tx.Memos?.[0]?.Memo?.MemoData === item.memo)
  }
  const sent = outgoing.rows.filter(relevant)
  const received = incoming.rows.filter(relevant)
  const payment = validatedPayment(sent[0], item.hash, bytes)
  if (sent.length !== 1 || received.length !== 1 || !payment || payment.to !== item.recipient ||
      payment.fee !== item.fee || payment.sequence !== item.seq || payment.data !== item.memo ||
      received[0].hash !== item.hash || received[0].ledger_index !== sent[0].ledger_index) {
    throw new Error('Unconfirmed history')
  }
  box.confirm(id, received[0], end)
  return { start, end, ledger: sent[0].ledger_index, pages: incoming.pages + outgoing.pages, payments: sent.length }
}

export async function resume(box: Outbox, id: string) {
  const item = box.get(id)
  if (item.state === 'confirmed') return { state: item.state, ledger: item.ledger, attempts: item.attempts }
  if (item.state !== 'uncertain') throw new Error('Never submitted')
  for (const [attempt, node] of [1, 2, 0].entries()) {
    if (attempt) await delay(500 * 2 ** (attempt - 1))
    try {
      return await withNode(node, async client => {
        await subscribe(client, item.recipient)
        const close = await nextClose(client)
        const info = await status(client)
        const proof = await catchUp(client, box, id, info.ranges, info.ledger)
        return { node, close, ...proof, state: box.get(id).state, attempts: item.attempts }
      })
    } catch {
      console.warn('No se confirmó el intervalo en el nodo', node)
    }
  }
  throw new Error('Pending without proof')
}
