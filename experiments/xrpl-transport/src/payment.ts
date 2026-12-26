import { encode, type Payment } from 'xrpl'

export function memos(bytes: Buffer) {
  return [{ Memo: { MemoData: bytes.toString('hex').toUpperCase() } }]
}

export function memoSize(bytes: Buffer) {
  const baseline: Payment = {
    TransactionType: 'Payment', Amount: '1',
    Account: 'rrrrrrrrrrrrrrrrrrrrrhoLvTp', Destination: 'rrrrrrrrrrrrrrrrrrrrBZbvji',
  }
  return (encode({ ...baseline, Memos: memos(bytes) }).length - encode(baseline).length) / 2
}

export function makePayment(from: string, to: string, sequence: number, ledger: number, fee: string, data: Buffer): Payment {
  if (from === to || !/^\d{1,3}$/.test(fee) || Number(fee) < 1 || Number(fee) > 100 ||
      !Number.isSafeInteger(sequence) || sequence <= 0 || !Number.isSafeInteger(ledger) || ledger <= 0 ||
      data.length !== 64) throw new Error('Payment outside trial limits')
  return {
    TransactionType: 'Payment', Account: from, Destination: to, Amount: '1',
    Sequence: sequence, Fee: fee, LastLedgerSequence: ledger + 12, Memos: memos(data),
  }
}

export function validatedPayment(record: unknown, hash: string) {
  if (!record || typeof record !== 'object') return
  const r = record as Record<string, unknown>
  const tx = r.tx_json as Payment | undefined
  const meta = r.meta as { TransactionResult?: string, delivered_amount?: unknown } | undefined
  const data = tx?.Memos?.[0]?.Memo?.MemoData
  if (r.validated !== true || r.hash !== hash || typeof r.ledger_index !== 'number' ||
      !Number.isSafeInteger(r.ledger_index) || r.ledger_index < 1 ||
      meta?.TransactionResult !== 'tesSUCCESS' || meta.delivered_amount !== '1' ||
      tx?.TransactionType !== 'Payment' || (tx.DeliverMax ?? tx.Amount) !== '1' ||
      typeof tx.Account !== 'string' || typeof tx.Destination !== 'string' || tx.Account === tx.Destination ||
      tx.Memos?.length !== 1 || typeof data !== 'string' || !/^[0-9A-F]{128}$/i.test(data)) return
  return { ledger: r.ledger_index, from: tx.Account, to: tx.Destination, data, fee: tx.Fee }
}
