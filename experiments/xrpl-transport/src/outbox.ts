import { DatabaseSync } from 'node:sqlite'
import { decode, hashes, type Payment } from 'xrpl'
import { assemble } from './frames.ts'
import { buildPayment, validatedPayment, validityLedgers } from './payment.ts'

type Item = {
  id: string, hash: string, state: 'queued' | 'uncertain' | 'confirmed',
  sender: string, recipient: string, seq: number, fee: string, memo: string,
  expiry: number, cursor: number, attempts: number, ledger: number | null,
}

// Only for disposable Testnet accounts and synthetic data. No private keys.
export class Outbox {
  private db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA journal_mode=DELETE;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS outbox(
        id TEXT PRIMARY KEY, network INTEGER NOT NULL DEFAULT 1 CHECK(network=1),
        hash TEXT NOT NULL UNIQUE, blob TEXT, sender TEXT NOT NULL, recipient TEXT NOT NULL,
        seq INTEGER NOT NULL, fee TEXT NOT NULL, memo TEXT NOT NULL,
        expiry INTEGER NOT NULL, cursor INTEGER NOT NULL, ledger INTEGER,
        state TEXT NOT NULL DEFAULT 'queued', attempts INTEGER NOT NULL DEFAULT 0,
        UNIQUE(sender,seq),
        CHECK((state='queued' AND attempts=0 AND blob IS NOT NULL AND ledger IS NULL)
          OR (state='uncertain' AND attempts=1 AND blob IS NULL AND ledger IS NULL)
          OR (state='confirmed' AND attempts=1 AND blob IS NULL AND ledger IS NOT NULL))
      ) STRICT;
    `)
  }

  close() { this.db.close() }

  enqueue(id: string, signed: { hash: string, tx_blob: string }, cursor: number) {
    const tx = decode(signed.tx_blob) as unknown as Payment
    const memo = tx.Memos?.[0]?.Memo?.MemoData
    if (!/^[a-f0-9]{32}$/.test(id) || hashes.hashSignedTx(signed.tx_blob) !== signed.hash ||
        tx.TransactionType !== 'Payment' || tx.Amount !== '1' || tx.NetworkID != null ||
        !tx.Sequence || !tx.Fee || !memo || tx.LastLedgerSequence !== cursor + validityLedgers) {
      throw new Error('Invalid test payment')
    }
    const data = Buffer.from(memo, 'hex')
    if (data.length !== 64 && !['XV03', 'XR03'].includes(assemble([data]).subarray(0, 4).toString())) {
      throw new Error('Unexpected memo')
    }
    const expected = buildPayment(tx.Account, tx.Destination, tx.Sequence, cursor, tx.Fee, data)
    if (Object.keys(tx).some(k => !Object.hasOwn(expected, k) && !['SigningPubKey', 'TxnSignature'].includes(k)) ||
        tx.Memos?.length !== 1 || Object.keys(tx.Memos[0].Memo).length !== 1) throw new Error('Unexpected fields')
    this.db.prepare(`INSERT INTO outbox(id,hash,blob,sender,recipient,seq,fee,memo,expiry,cursor)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id, signed.hash, signed.tx_blob, tx.Account, tx.Destination,
        tx.Sequence, tx.Fee, memo, tx.LastLedgerSequence, cursor)
  }

  get(id: string): Item {
    const row = this.db.prepare(`SELECT id,hash,state,sender,recipient,seq,fee,memo,expiry,cursor,attempts,ledger
      FROM outbox WHERE id=? AND network=1`).get(id)
    if (!row) throw new Error('Unknown intent')
    return row as Item
  }

  // Commit before network I/O. Concurrent workers cannot both take the same item.
  claim(id: string, tip: number) {
    const item = this.get(id)
    const row = this.db.prepare("SELECT blob FROM outbox WHERE id=? AND state='queued'").get(id)
    if (!row || typeof row.blob !== 'string' || hashes.hashSignedTx(row.blob) !== item.hash ||
        !Number.isSafeInteger(tip) || tip < item.cursor || tip >= item.expiry) throw new Error('Cannot submit')
    const update = this.db.prepare(`UPDATE outbox SET state='uncertain',attempts=1,blob=NULL
      WHERE id=? AND hash=? AND state='queued' AND blob=?
      AND NOT EXISTS (SELECT 1 FROM outbox prior WHERE prior.sender=outbox.sender
        AND prior.seq < outbox.seq AND prior.state!='confirmed')`).run(id, item.hash, row.blob)
    if (update.changes !== 1) throw new Error('Already claimed or earlier sequence pending')
    return row.blob
  }

  confirm(id: string, record: unknown, end: number) {
    const item = this.get(id)
    const p = validatedPayment(record, item.hash, item.memo.length / 2)
    if (!p || p.from !== item.sender || p.to !== item.recipient || p.data !== item.memo ||
        p.sequence !== item.seq || p.fee !== item.fee || !Number.isSafeInteger(end) ||
        p.ledger > item.expiry || p.ledger > end) throw new Error('Mismatched payment')
    if (item.state === 'confirmed' && item.ledger === p.ledger) return false
    if (p.ledger <= item.cursor) throw new Error('Stale payment')
    // Cursor and completion become durable in the very same SQLite statement.
    const update = this.db.prepare(`UPDATE outbox SET state='confirmed',ledger=?,cursor=?
      WHERE id=? AND hash=? AND state='uncertain'`).run(p.ledger, end, id, item.hash)
    if (update.changes !== 1) throw new Error('Unexpected state')
    return true
  }
}
