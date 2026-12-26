import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode, encode, encodeForSigning } from 'ripple-binary-codec'
import { generateSeed, deriveKeypair, sign } from 'ripple-keypairs'
import { generate, identify } from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import { bill, invoiceState, invoicePayload, proofFor, rippleNow } from '../src/invoices.ts'
import { selectRuntime } from '../src/realms.ts'
import { accept, merge, hash, paymentPlan, prepare, submitPayment, checkPayment } from '../src/transport.ts'
import { receipt } from '../src/payments.ts'
import { rlusd } from '../src/trust.ts'
const entropy = async () => randomBytes(48)
const a = await identify(generate(await entropy()), false, 'split'),
  b = await identify(generate(await entropy()))
const card = (p: any) => parseCode(publicCode(mine(p)))
const from = pair(a, card(b)),
  to = pair(b, card(a))
const now = rippleNow()
async function fixture(unit: 'XRP' | 'RLUSD' = 'XRP') {
  const event = { kind: 'invoice' as const, unit, value: '0.01', ttl: 3600, note: 'Private 🚲' }
  const pending = await prepare(from, card(to), event, entropy, 9, 298, '10')
  const ref = pending.hash
  const { Amount, ...fields } = decode(pending.blob)
  const request = {
    hash: ref,
    validated: true,
    ledger_index: 299,
    tx_json: { ...fields, DeliverMax: Amount, date: now - 10 },
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: Amount },
  }
  const p = merge(to, [request], 300)
  const x = bill(p, ref)
  const rows: any[] = [request]
  const intent = { kind: 'invoice' as const, ref }
  const call = async (cmd: string, { account }: any = {}) => {
    const page = { validated: true, account, ledger_index: 300 }
    if (cmd === 'ledger') return { ...page, ledger: { close_time: now } }
    if (cmd === 'fee') return { drops: { open_ledger_fee: '10' } }
    if (cmd === 'server_state')
      return { state: { validated_ledger: { seq: 300, reserve_base: 1000000, reserve_inc: 200000 } } }
    if (cmd === 'account_info')
      return {
        ...page,
        account_data: { Account: account, Sequence: 10, OwnerCount: 0, Balance: '8000000', Flags: 0 },
      }
    if (cmd === 'account_lines')
      return {
        ...page,
        lines: [{ account: rlusd.issuer, currency: rlusd.currency, balance: '5', limit: '10' }],
      }
    if (cmd === 'account_tx')
      return { ...page, ledger_index_min: 299, ledger_index_max: 300, transactions: rows }
    throw Error(cmd)
  }
  const q = await paymentPlan(call, p, intent, 300)
  const pairKeys = deriveKeypair(
    generateSeed({ entropy: Buffer.from(b.keys!.transport, 'base64'), algorithm: 'ed25519' })
  )
  function settle(change: any = {}) {
    const unsigned = { ...q.tx, LastLedgerSequence: 312, SigningPubKey: pairKeys.publicKey, ...change }
    const tx = { ...unsigned, TxnSignature: sign(encodeForSigning(unsigned), pairKeys.privateKey) }
    const { Amount, ...data } = tx
    return {
      hash: hash(encode(tx)),
      validated: true,
      ledger_index: 300,
      tx_json: { ...data, DeliverMax: Amount, date: now },
      meta: { TransactionResult: 'tesSUCCESS', delivered_amount: Amount },
    }
  }
  return { p, x, pending, ref, event, q, rows, call, intent, settle, request }
}
test('invoice terms stay inside a signed encrypted Testnet message', async () => {
  const { event, pending, x, request } = await fixture()
  assert.deepEqual(x.event, event)
  assert.ok(!Buffer.from(pending.blob, 'hex').includes(event.note))
  for (const change of [
    { ttl: 0 },
    { unit: 'USD' },
    { value: '0' },
    { value: '1.200' },
    { value: '1e2' },
    { note: 'a\nb' },
    { value: '0.0000001' },
  ])
    assert.throws(() => invoicePayload({ ...event, ...change } as any))
  await assert.rejects(prepare({ ...from, mainnet: true }, card(to), event, entropy, 1, 1, '10'))
  assert.equal(accept({ ...to, mainnet: true }, request, 300), undefined)
})
for (const unit of ['XRP', 'RLUSD'] as const)
  test(unit + ' exact invoice, validated receipts and duplicate prevention', async () => {
    const { p, x, settle, request, ref, q, rows, intent, call } = await fixture(unit)
    const row = settle()
    assert.equal(q.tx.InvoiceID, ref)
    assert.deepEqual(q.tx.Amount, unit === 'XRP' ? '10000' : { ...rlusd, value: '0.01' })
    if (unit === 'RLUSD') assert.deepEqual(q.tx.Amount, q.tx.SendMax)
    for (const user of [from, to]) {
      const next = merge(user, [row, request, row], 300)
      assert.equal(invoiceState(next, x), 'billPaid')
      assert.equal(next.settled?.[ref].hash, row.hash)
      assert.equal(Object.keys(next.settled!).length, 1)
    }
    for (const change of [
      { Flags: 131072 },
      { Destination: b.account },
      { InvoiceID: 'F'.repeat(64) },
      { Amount: '1' },
      ...(unit === 'RLUSD' ? [{ Amount: { ...rlusd, issuer: a.account, value: '0.01' } }] : []),
    ])
      assert.equal(proofFor(x, settle(change), 300, hash), undefined)
    for (const bad of [
      { hash: 'A'.repeat(64) },
      { validated: false },
      { ledger_index: 301 },
      { meta: { ...row.meta, delivered_amount: '1' } },
      { meta: { ...row.meta, TransactionResult: 'tecPATH_DRY' } },
    ])
      assert.equal(proofFor(x, { ...row, ...bad }, 300, hash), undefined)
    const job = { hash: row.hash, first: 300, last: 312, sequence: 10, type: 'Payment', invoice: ref }
    await assert.rejects(
      receipt(
        async () => ({ ...row, meta: { ...row.meta, delivered_amount: 'unavailable' } }),
        { ...p, paymentJob: job },
        290,
        300,
        hash
      )
    )
    assert.equal(await receipt(async () => row, { ...p, paymentJob: job }, 290, 300, hash), 'valid')
    rows.push(row)
    await assert.rejects(paymentPlan(call, p, intent, 300), { reason: 'billPaid' })
    await assert.rejects(paymentPlan(call, { ...p, mainnet: true }, intent, 300))
    await assert.rejects(
      paymentPlan(call, { ...p, letters: [{ ...x, event: { ...x.event, value: '1' } }] }, intent, 300)
    )
    rows.length = 0
    await assert.rejects(paymentPlan(call, p, intent, 300), { reason: 'billUnknown' })
  })
test('expiry follows ledger time, pending and late settlements are distinct', async () => {
  const { p, x, ref, settle, call, intent } = await fixture()
  const until = x.date + x.event.ttl
  assert.equal(invoiceState(p, x, until - 1), 'billDue')
  assert.equal(invoiceState(p, x, until), 'billExpired')
  assert.equal(invoiceState({ ...p, failedInvoice: ref }, x, until - 1), 'billFailed')
  const row = settle()
  row.tx_json.date = until
  assert.equal(invoiceState(merge(p, [row], 300), x, until), 'billLate')
  const original = Date.now
  try {
    Date.now = () => 1000 * (until + 946684800)
    await assert.rejects(
      paymentPlan(
        async (c, args) =>
          c === 'ledger'
            ? { validated: true, ledger_index: 300, ledger: { close_time: until } }
            : call(c, args),
        p,
        intent,
        300
      ),
      { reason: 'billExpired' }
    )
  } finally {
    Date.now = original
  }
})

test('recheck after authentication, persist before submit and reconcile lost responses without resending', async (t) => {
  const { p, x, ref, rows, call, q, intent, settle } = await fixture('RLUSD')
  const original = globalThis.WebSocket
  let current = p
  const writes: string[] = []
  const validated = settle()
  selectRuntime(p)
  t.after(() => {
    selectRuntime()
    globalThis.WebSocket = original
  })
  globalThis.WebSocket = class {
    readyState = 1
    onopen!: () => void
    onmessage!: (event: any) => void
    onerror!: () => void
    constructor() {
      queueMicrotask(() => this.onopen())
    }
    close() {}
    async send(data: string) {
      const r = JSON.parse(data)
      if (r.command === 'submit') {
        writes.push(r.tx_blob)
        assert.equal(current.paymentJob?.hash, hash(r.tx_blob))
        this.onerror()
        return
      }
      const result =
        r.command === 'server_info'
          ? { info: { network_id: 1, validated_ledger: { seq: 300, age: 1 }, complete_ledgers: '1-300' } }
          : r.command === 'tx'
            ? validated
            : await call(r.command, r)
      this.onmessage({ data: JSON.stringify({ type: 'response', id: r.id, status: 'success', result }) })
    }
  } as any
  const save = async (next: typeof p) => {
    current = JSON.parse(JSON.stringify(next))
  }
  const active = () => true
  await assert.rejects(
    submitPayment(p, intent, q, active, async () => false, save),
    { reason: 'authFail' }
  )
  await assert.rejects(
    submitPayment(
      p,
      intent,
      q,
      active,
      async () => {
        rows.push(validated)
        return true
      },
      save
    ),
    { reason: 'billPaid' }
  )
  assert.equal(writes.length, 0)
  assert.equal(current.paymentJob, undefined)
  rows.pop()
  const job = await submitPayment(p, intent, q, active, async () => true, save)
  assert.equal(job.hash, validated.hash)
  assert.equal(current.paymentJob?.invoice, ref)
  assert.equal(invoiceState(current, x), 'billProcessing')
  const synced = merge(current, [validated], 300)
  assert.equal(synced.paymentJob, undefined)
  assert.equal(invoiceState(synced, x), 'billPaid')
  assert.equal(await checkPayment(current, active, save), 'valid')
  assert.equal(current.paymentJob, undefined)
  assert.equal(current.settled?.[ref].hash, job.hash)
  assert.equal(writes.length, 1)
})
