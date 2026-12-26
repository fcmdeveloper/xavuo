import test from 'node:test'
import assert from 'node:assert/strict'
import { activityPage, combineActivity } from '../src/activity.ts'
import { nodes } from '../src/core.ts'
const range = { low: 10, high: 110 }
const record = {
  hash: 'A'.repeat(64),
  validated: true,
  ledger_index: 99,
  tx_json: {
    Account: 'other',
    Destination: 'self',
    TransactionType: 'Payment',
    DeliverMax: '999999',
    Fee: '10',
    Memos: [{ Memo: { MemoData: '0102', MemoType: '00' } }, { Memo: { MemoData: 'FE' } }],
  },
  meta: { TransactionIndex: 3, TransactionResult: 'tesSUCCESS', delivered_amount: '1' },
}
const reply = {
  account: 'self',
  validated: true,
  ledger_index_min: 10,
  ledger_index_max: 110,
  transactions: [record],
  marker: { ledger: 99, seq: 3 },
}
test('read-only audit uses delivered amount, raw Memos, server-specific cursor and fixed range', async () => {
  const page = await activityPage(
    async (command, params: any) => {
      assert.equal(command, 'account_tx')
      assert.equal(params.forward, false)
      assert.equal(params.account, 'self')
      return reply
    },
    'self',
    range,
    nodes[0]
  )
  const tx = page.rows[0]
  assert.equal(tx.delivered, '0.000001 XRP')
  assert.equal(tx.direction, 'incomingTx')
  assert.equal(tx.memos.length, 2)
  assert.equal(tx.memos[0].MemoData, '0102')
  const failed = {
    ...record,
    hash: 'F'.repeat(64),
    ledger_index: 80,
    tx_json: { Account: 'self', TransactionType: 'AccountSet', Fee: '15' },
    meta: { TransactionResult: 'tecFAILED', TransactionIndex: 4 },
  }
  const older = await activityPage(
    async (_, params: any) => {
      assert.equal(params.ledger_index_max, 110)
      assert.deepEqual(params.marker, reply.marker)
      return { ...reply, transactions: [failed, record], marker: undefined }
    },
    'self',
    { ...range, high: 120 },
    nodes[0],
    page.cursor
  )
  assert.equal(older.cursor, undefined)
  const combined = combineActivity(page.rows, older.rows)
  assert.equal(combined.length, 2)
  assert.equal(combined[1].delivered, undefined)
  assert.equal(combined[1].type, 'AccountSet')
  assert.equal(combined[1].fee, '15')
  const load = async () => reply
  await assert.rejects(activityPage(load, 'self', range, nodes[1], page.cursor))
  await assert.rejects(activityPage(load, 'self', range, nodes[0], page.cursor))
  await assert.rejects(activityPage(load, 'another', range, nodes[0], page.cursor))
})
test('rejects unvalidated, incomplete or malformed pages', async () => {
  for (const response of [
    { ...reply, validated: false },
    { ...reply, account: 'wrong' },
    { ...reply, ledger_index_min: 50 },
    ...[
      { validated: false },
      { hash: 'bad' },
      { ledger_index: 111 },
      { tx_json: { ...record.tx_json, Memos: [{ Memo: { MemoData: 'F' } }] } },
    ].map((props) => ({ ...reply, transactions: [{ ...record, ...props }] })),
  ]) {
    await assert.rejects(activityPage(async () => response, 'self', range, nodes[0]))
  }
})
