import { setTimeout as delay } from 'node:timers/promises'
import type { Client, Payment } from 'xrpl'
import { status } from './network.ts'
import { validatedPayment } from './payment.ts'

type Signed = { hash: string, tx_blob: string }

export async function submit(client: Client, blob: string) {
  try {
    const { result } = await client.request({ command: 'submit', tx_blob: blob })
    return /^[a-zA-Z0-9_]{1,48}$/.test(result.engine_result) ? result.engine_result : 'unknown'
  } catch (err) {
    const data = (err as { data?: {error?: string, error_exception?: string} })?.data
    if (data?.error === 'invalidTransaction' && /memo exceeds the maximum allowed size/i.test(data.error_exception ?? '')) {
      return 'memoTooLarge'
    }
    return 'unknown'
  }
}

// No signing capability here. Only retransmit the original bytes on a verified,
// still-open sequence after looking for the previous hash.
export async function reconcile(client: Client, tx: Payment, signed: Signed, retry: boolean) {
  const bytes = tx.Memos![0].Memo.MemoData!
  const expiry = tx.LastLedgerSequence!
  let retried = false
  for (let i = 0; i < 16; i++) {
    const found = await client.request({ command: 'tx', transaction: signed.hash, api_version: 2 })
      .catch((err: unknown) => {
        if ((err as { data?: { error?: string } })?.data?.error === 'txnNotFound') return null
        throw err
      })
    if (found?.result.validated) {
      const p = validatedPayment(found.result, signed.hash, bytes.length / 2)
      if (!p || p.data !== bytes || p.from !== tx.Account || p.to !== tx.Destination ||
          p.fee !== tx.Fee || p.sequence !== tx.Sequence || p.ledger > expiry) throw new Error('Payment mismatch')
      return { ledger: p.ledger, fee: p.fee, retried }
    }
    const info = await status(client)
    if (info.ledger >= expiry) throw new Error('Deadline reached, verify history')
    if (!found && retry && !retried) {
      const { result } = await client.request({ command: 'account_info', account: tx.Account, ledger_index: 'validated' })
      if (result.validated && result.account_data.Account === tx.Account && result.account_data.Sequence === tx.Sequence &&
          result.ledger_index != null && result.ledger_index >= info.ledger && result.ledger_index < expiry) {
        retried = true
        console.log({ retry: await submit(client, signed.tx_blob) })
      }
    }
    await delay(1500)
  }
  throw new Error('Unconfirmed')
}
