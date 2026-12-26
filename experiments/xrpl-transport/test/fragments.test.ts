import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Client } from 'xrpl'
import { assemble, capacity, split } from '../src/frames.ts'
import { buildPayment, memoSize } from '../src/payment.ts'
import { scan } from '../src/scan.ts'
import { reconcile } from '../src/reconcile.ts'

const input = Buffer.alloc(1934, 42)
const [a, b] = split(input)
test('bounded frames round-trip out of order with repeated identical fragments', () => {
  for (const n of [1, capacity, capacity + 1, 8 * capacity]) {
    const data = Buffer.alloc(n, 3)
    assert.deepEqual(assemble(split(data).reverse()), data)
  }
  assert.deepEqual(assemble([b, a, a]), input)
  assert.deepEqual([a.length, b.length], [1019, 1017])
  assert.deepEqual([a, b, Buffer.alloc(1020)].map(memoSize), [1026, 1024, 1027])
  assert.throws(() => split(Buffer.alloc(0)))
  assert.throws(() => split(Buffer.alloc(8 * capacity + 1)))
})

test('missing, mixed, conflicting, truncated and corrupted fragments fail closed', () => {
  const bad = Buffer.from(a)
  bad[100] ^= 1
  assert.throws(() => assemble([a]), /Missing/)
  assert.throws(() => assemble([bad, b]), /Digest/)
  assert.throws(() => assemble([a, bad, b]), /Conflicting/)
  for (const f of [split(input)[0], a.subarray(0, 300), Buffer.alloc(1020)]) {
    assert.throws(() => assemble([f, b]))
  }
  for (const offset of [0, 17, 18, 19]) {
    const changed = Buffer.from(a)
    changed[offset] = 255
    assert.throws(() => assemble([changed, b]))
  }
})

const sender = 'rrrrrrrrrrrrrrrrrrrrrhoLvTp'
const to = 'rrrrrrrrrrrrrrrrrrrrBZbvji'
const rows = [a,b].map((d,i) => ({
  hash: (i ? 'B' : 'A').repeat(64), ledger_index: 101 + i, validated: true,
  tx_json: buildPayment(sender, to, 50 + i, 100, '10', d),
  meta: { delivered_amount: '1', TransactionResult: 'tesSUCCESS' },
}))
const signed = { hash: rows[0].hash, tx_blob: 'ABCD' }
function reader(transactions: object[]) {
  return { request: async ({ command }: { command: string }) => ({ result: command === 'tx' ? rows[0] : {
    account: to, ledger_index_min: 89, ledger_index_max: 110, transactions,
  } }) } as unknown as Client
}

test('history deduplicates repeated rows but flags a second payment for the same slot', async () => {
  const result = await scan(reader([rows[1], ...rows]), '1-110', signed.hash, 110)
  assert.equal(result.payments, 2)
  assert.equal(result.bytes, input.length)
  await assert.rejects(scan(reader([...rows, { ...rows[1], hash: 'C'.repeat(64) }]), '1-110', signed.hash, 110), /Duplicate/)
  await assert.rejects(scan(reader([rows[0]]), '1-110', signed.hash, 110), /Missing/)
  await assert.rejects(scan(reader(rows), '1-95,97-110', signed.hash, 110), /Coverage/)
  await assert.rejects(scan(reader([{ ...rows[0], ledger_index: 111 }]), '1-110', signed.hash, 110), /Invalid ledger/)
})

test('sender verification rejects extra outgoing payments', async () => {
  const client = { request: async ({command, account}: {command: string, account: string}) =>
    ({ result: command === 'tx' ? rows[0] : {
      account, ledger_index_min: 89, ledger_index_max: 110,
      transactions: account === to ? rows : [...rows, { ...rows[0], hash: 'F'.repeat(64) }],
    } })
  } as unknown as Client
  await assert.rejects(scan(client, '1-110', signed.hash, 110, true), /Sender history mismatch/)
})

function writer(seq: number, tip: number) {
  const blobs: string[] = []
  let reads = 0
  const client = { request: async ({ command, tx_blob }: { command: string, tx_blob: string }) => {
    if (command === 'tx') {
      if (reads++ === 0) throw { data: { error: 'txnNotFound' } }
      return { result: rows[0] }
    }
    if (command === 'server_info') return { result: { info: {
      network_id: 1, complete_ledgers: '1-' + tip, validated_ledger: { seq: tip, age: 1 },
    } } }
    if (command === 'account_info') return { result: { validated: true, ledger_index: tip,
      account_data: { Account: sender, Sequence: seq } } }
    if (command === 'submit') {
      blobs.push(tx_blob)
      throw new Error('Lost response')
    }
    throw new Error('Unexpected request')
  } } as unknown as Client
  return { client, blobs }
}

test('a missing hash permits only the original signed bytes and at most one retry', async () => {
  const { client, blobs } = writer(50, 100)
  const result = await reconcile(client, rows[0].tx_json, signed, true)
  assert.equal(result.retried, true)
  assert.deepEqual(blobs, [signed.tx_blob])
})

test('expired, already validated or advanced sequences cannot cause a retry', async () => {
  const expired = writer(50, 112)
  await assert.rejects(reconcile(expired.client, rows[0].tx_json, signed, true), /Deadline/)
  assert.deepEqual(expired.blobs, [])
  const advanced = writer(51, 101)
  await reconcile(advanced.client, rows[0].tx_json, signed, true)
  await reconcile(advanced.client, rows[0].tx_json, signed, true)
  assert.deepEqual(advanced.blobs, [])
})
