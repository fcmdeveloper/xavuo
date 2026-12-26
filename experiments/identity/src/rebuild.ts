import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { assemble } from '../../xrpl-transport/src/frames.ts'
import { readWindow } from '../../xrpl-transport/src/history.ts'
import { withNode } from '../../xrpl-transport/src/network.ts'
import { validatedPayment } from '../../xrpl-transport/src/payment.ts'
import { transportWallet, type Backup } from './identity.ts'
import { MessagingProfile } from './rotation.ts'

// Fresh process, read-only. No cards, message bytes, database, expected hashes or private keys in argv.
async function rebuild(backup: Backup, start: number, end: number) {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 ||
      end < start || end - start > 128) throw new Error()
  const account = (await transportWallet(backup)).classicAddress
  for (const node of [1, 2, 0]) {
    try {
      const { rows } = await withNode(node, (client, info) => readWindow(client, account, info.ranges, start, end))
      const events = rows.flatMap(row => {
        const tx = row.tx_json
        if (tx?.TransactionType !== 'Payment' || !row.hash) return []
        const hex = tx.Memos?.[0]?.Memo?.MemoData
        if (!hex) return []
        const p = validatedPayment(row, row.hash, hex.length / 2)
        if (!p) throw new Error()
        const frame = Buffer.from(p.data, 'hex')
        return [{ ...p, frame, hash: row.hash, format: assemble([frame]).subarray(0, 4).toString() }]
      })
      const [first, second, index] = events
      if (events.length !== 3 || index.from !== account || index.format !== 'XR03' ||
          first.ledger >= second.ledger || second.ledger >= index.ledger) throw new Error()
      const profile = await MessagingProfile.restore(backup, account, [index.frame], 1)
      try {
        if (profile.count !== 2 || profile.epoch !== 1 || profile.contact.account !== index.to) throw new Error()
        const messages = []
        for (const p of [first, second]) {
          if (p.from !== profile.contact.account || p.to !== account || p.format !== 'XV03') throw new Error()
          messages.push(await profile.history([p.frame]))
        }
        if (messages[0].id === messages[1].id) throw new Error()
        return {
          node, hashes: events.map(e => e.hash),
          checks: messages.map(m => createHash('sha256').update(m.text).digest('hex')),
        }
      } finally { profile.lock() }
    } catch { /* Try another source for the entire bounded window. */ }
  }
  throw new Error()
}

try {
  const { backup, start, end } = JSON.parse(readFileSync(0, 'utf8'))
  process.stdout.write(JSON.stringify(await rebuild(backup, start, end)))
} catch {
  process.exitCode = 1
}
