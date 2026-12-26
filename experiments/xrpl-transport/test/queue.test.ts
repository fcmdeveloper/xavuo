import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Client, Wallet } from 'xrpl'
import { makePayment } from '../src/payment.ts'
import { Outbox } from '../src/outbox.ts'
import { catchUp, resume } from '../src/reconnect.ts'
import { estimate } from '../src/model.ts'

const id = 'a'.repeat(32)
function crash(file: string, stage: string) {
  const worker = fileURLToPath(new URL('./crash-worker.ts', import.meta.url))
  const child = spawnSync(process.execPath, ['--experimental-strip-types', worker, file, stage])
  assert.equal(child.signal, 'SIGKILL')
}

test('committed work survives SIGKILL before and after claim and recovery is idempotent', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'xavuo-test-'))
  const path = join(dir, 'outbox.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  crash(path, 'enqueue')
  const first = new Outbox(path)
  const item = first.get(id)
  assert.equal(item.state, 'queued')
  assert.throws(() => first.claim(id, 112))
  first.close()
  crash(path, 'claim')
  const second = new Outbox(path)
  assert.equal(second.get(id).state, 'uncertain')
  assert.throws(() => second.claim(id, 101))
  const tx = makePayment(item.sender, item.recipient, item.seq, 100, item.fee, Buffer.from(item.memo, 'hex'))
  const row = { tx_json: tx, hash: item.hash, validated: true, ledger_index: 103,
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' } }
  const client = (rows: object[], max = 105) => ({ request: async ({ command, account }: {command: string, account: string}) => {
    assert.equal(command, 'account_tx')
    return {result: { account, validated: true, ledger_index_min: 101, ledger_index_max: max, transactions: rows }}
  } }) as unknown as Client
  await assert.rejects(catchUp(client([]), second, id, '1-105', 105))
  await assert.rejects(catchUp(client([row]), second, id, '102-105', 105))
  await assert.rejects(catchUp(client([row, row]), second, id, '1-105', 105))
  await assert.rejects(catchUp(client([{...row, tx_json: {...tx, Fee:'11'}}]), second, id, '1-105', 105))
  assert.equal(second.get(id).cursor, 100)
  await catchUp(client([row]), second, id, '1-105', 105)
  second.close()
  const final = new Outbox(path)
  assert.equal(final.get(id).cursor, 105)
  assert.equal(final.confirm(id, row, 105), false)
  assert.deepEqual(await resume(final, id), { state: 'confirmed', ledger: 103, attempts: 1 })
  await assert.rejects(catchUp(client([row]), final, id, '1-112', 112, true), /final history/)
  await assert.rejects(catchUp(client([row]), final, id, '1-115', 115, true), /Incomplete search/)
  const report = await catchUp(client([row], 112), final, id, '1-115', 115, true)
  assert.equal(report.end, 112)
  assert.equal(final.get(id).cursor, 105)
  assert.throws(() => final.claim(id, 106))
  final.close()
})

test('two database handles can claim an intent only once, without saving the wallet', t => {
  const dir = mkdtempSync(join(tmpdir(), 'xavuo-test-'))
  const path = join(dir, 'outbox.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const a = new Outbox(path)
  const b = new Outbox(path)
  const sender = Wallet.generate()
  const tx = makePayment(sender.classicAddress, Wallet.generate().classicAddress, 7, 100, '10', Buffer.alloc(64))
  const signed = sender.sign(tx)
  assert.throws(() => a.enqueue(id, { ...signed, hash: '0'.repeat(64) }, 100))
  a.enqueue(id, signed, 100)
  assert.throws(() => b.enqueue(id, signed, 100))
  assert.throws(() => b.enqueue('b'.repeat(32), signed, 100))
  assert.equal(b.claim(id, 101), signed.tx_blob)
  assert.throws(() => a.claim(id, 101))
  assert.equal(a.get(id).attempts, 1)
  a.close()
  b.close()
  const disk = readFileSync(path)
  assert.equal(disk.includes(sender.seed!), false)
  assert.equal(disk.includes(sender.privateKey), false)
})

test('an earlier uncertain sequence blocks the next queued item until confirmed', () => {
  const box = new Outbox(':memory:')
  const sender = Wallet.generate()
  const recipient = Wallet.generate().classicAddress
  const payment = makePayment(sender.classicAddress, recipient, 7, 100, '10', Buffer.alloc(64))
  const first = sender.sign(payment)
  const second = sender.sign({ ...payment, Sequence: 8 })
  const next = 'b'.repeat(32)
  box.enqueue(id, first, 100)
  box.enqueue(next, second, 100)
  assert.throws(() => box.claim(next, 100))
  box.claim(id, 100)
  assert.throws(() => box.claim(next, 101))
  box.confirm(id, { validated: true, ledger_index: 102, hash: first.hash, tx_json: payment,
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' } }, 102)
  assert.equal(box.claim(next, 102), second.tx_blob)
  box.close()
})

test('costs separate fees from value sent and scale by fragment count', () => {
  const small = estimate(1000, 30, 968, 10)
  assert.equal(small.monthlyFeesXrp, 9)
  assert.equal(small.monthlyTransferXrp, 0.9)
  assert.equal(small.daily, 30000)
  assert.equal(estimate(1000, 30, 969, 10).monthlyDebitXrp, 19.8)
  assert.equal(estimate(1000, 30, 1934, 100).monthlyDebitXrp, 181.8)
  assert.throws(() => estimate(1, 30, 8 * 968 + 1, 10))
  assert.throws(() => estimate(Number.MAX_SAFE_INTEGER, 30, 968, 10))
  assert.throws(() => estimate(1, 1, 64, 101))
})
