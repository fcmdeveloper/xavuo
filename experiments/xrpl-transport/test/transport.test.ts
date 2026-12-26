import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Client } from 'xrpl'
import { checkArgs, checkNetwork, covers } from '../src/network.ts'
import { makePayment, memoSize, validatedPayment } from '../src/payment.ts'
import { history } from '../src/history.ts'

const args = ['--network', 'testnet']
test('only explicit Testnet and a separate write flag are accepted', () => {
  checkArgs(args)
  checkArgs([...args, '--send-one-drop'], true)
  for (const invalid of [[], ['--network', 'mainnet'], [...args, '--url', 'other'], [...args, '--send-one-drop']]) {
    assert.throws(() => checkArgs(invalid))
  }
  assert.throws(() => checkArgs(args, true))
  checkNetwork(1)
  for (const id of [0, 2, '1', undefined, null]) assert.throws(() => checkNetwork(id))
})

test('a history gap or malformed interval fails closed', () => {
  assert.ok(covers('1-9,12-21', 12, 21))
  assert.ok(covers('9', 9, 9))
  for (const ranges of ['1-9,12-21', '', '3-18', '1-19-22', '0-50']) {
    assert.equal(covers(ranges, 2, 18), false)
  }
})

test('codec size includes the Memos field and length prefix', () => {
  assert.equal(memoSize(Buffer.alloc(64)), 70)
  assert.equal(memoSize(Buffer.alloc(1017)), 1024)
  assert.equal(memoSize(Buffer.alloc(1018)), 1025)
})

const hash = 'A'.repeat(64)
const to = 'rrrrrrrrrrrrrrrrrrrrBZbvji'
const tx = makePayment('rrrrrrrrrrrrrrrrrrrrrhoLvTp', to, 10, 100, '10', Buffer.alloc(64))
const meta = { TransactionResult: 'tesSUCCESS', delivered_amount: '1' }
const row = { validated: true, hash, ledger_index: 101, tx_json: tx, meta }

test('the trial caps cost, lifetime and payload and excludes self-payments', () => {
  assert.equal(tx.Amount, '1')
  assert.equal(tx.LastLedgerSequence, 112)
  assert.equal(tx.NetworkID, undefined)
  for (const fee of ['101', '0', '1.2', '-1']) assert.throws(() => makePayment('a', 'b', 1, 1, fee, Buffer.alloc(64)))
  assert.throws(() => makePayment(to, to, 1, 1, '10', Buffer.alloc(64)))
  assert.throws(() => makePayment('a', 'b', 1, 1, '10', Buffer.alloc(65)))
})

test('a validated exact delivery and matching hash are required', () => {
  assert.ok(validatedPayment(row, hash))
  for (const change of [{ validated: false }, { hash: 'B'.repeat(64) }, { meta: { ...meta, delivered_amount: '0' } },
    { meta: { ...meta, TransactionResult: 'tecFAILED' } }, { tx_json: { ...tx, Memos: [] } }]) {
    assert.equal(validatedPayment({ ...row, ...change }, hash), undefined)
  }
})

function mock(pages: object[]) {
  return { request: async ({ command }: { command: string }) => {
    if (command === 'tx') return { result: row }
    const page = pages.shift()
    if (!page) throw new Error('Unexpected page')
    return { result: { ledger_index_min: 71, ledger_index_max: 101, account: to, transactions: [], ...page } }
  } } as unknown as Client
}

test('history follows markers and confirms the target once', async () => {
  const result = await history(mock([{ marker: 'next' }, { transactions: [row] }]), hash, '1-101')
  assert.equal(result.pages, 2)
  assert.equal(result.matches, 1)
})

test('history rejects gaps, missing payments, duplicates and stuck pagination', async () => {
  await assert.rejects(history(mock([]), hash, '1-95,97-101'), /Coverage gap/)
  await assert.rejects(history(mock([{ ledger_index_min: 80 }]), hash, '1-101'), /Incomplete search/)
  await assert.rejects(history(mock([{}]), hash, '1-101'), /matches/)
  await assert.rejects(history(mock([{ transactions: [row, row] }]), hash, '1-101'), /matches/)
  await assert.rejects(history(mock([{ marker: 1 }, { marker: 1 }]), hash, '1-101'), /Repeated marker/)
})
