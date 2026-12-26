// Isolated live exercise. Never imported by the app or offline suite.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { decode } from 'ripple-binary-codec'
import { generate, identify } from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import { privateMode, selected } from '../src/realms.ts'
import { bill, invoiceState, periods, rippleNow } from '../src/invoices.ts'
import {
  fund,
  funded,
  send,
  sync,
  reviewPayment,
  submitPayment,
  checkPayment,
  checkInvoice,
} from '../src/transport.ts'

if (process.argv.length !== 3 || process.argv[2] !== '--testnet-2-accounts-4-operations')
  throw Error('Opt-in required')
const active = () => !privateMode && selected() === 'Testnet'
const entropy = async () => randomBytes(48)
const card = (p) => parseCode(publicCode(mine(p)))
const sent = new Map()
let stage = 'start'
const fee = (v) => assert.match(v, /^(?:[1-9][0-9]?|100)$/)
async function read(fn) {
  for (let i = 0; i < 15; i++) {
    const result = await fn().catch(() => null)
    if (result) return result
    await pause(2000)
  }
  throw Error('Unconfirmed')
}
async function trial() {
  assert.ok(active())
  const a = await identify(generate(await entropy()), false, 'split')
  const b = await identify(generate(await entropy()), false, 'split')
  let issuer = pair(a, card(b)),
    payer = pair(b, card(a))
  assert.notEqual(a.account, b.account)
  for (const p of [a, b]) {
    stage = 'fund'
    await fund(p.account, active)
    await read(() => funded(p.account, active))
  }
  const refresh = async (p, ref) =>
    read(async () => {
      const next = (await sync(p, active, false, 'rebuild')).profile
      return !next.pending && next.letters?.some((l) => l.hash === ref) ? next : null
    })
  async function request(unit, value, ttl, count) {
    stage = 'request ' + count
    const event = { kind: 'invoice', unit, value, ttl, note: 'Lake' }
    assert.ok(active() && sent.size === count - 1)
    await send(issuer, card(payer), event, entropy, active, async (next) => {
      const { hash, blob } = next.pending
      const tx = decode(blob)
      fee(tx.Fee)
      assert.ok(!sent.has(hash) && tx.TransactionType === 'Payment' && tx.Amount === '1')
      assert.ok(tx.Account === a.account && tx.Destination === b.account && tx.Memos.length === 1)
      assert.equal(tx.Memos[0].Memo.MemoData.slice(102, 110), '58563034')
      sent.set(hash, Number(tx.Fee))
      issuer = next
    })
    const ref = issuer.pending.hash
    issuer = await refresh(issuer, ref)
    payer = await refresh(payer, ref)
    const x = bill(payer, ref)
    assert.deepEqual(x.event, event)
    console.log('Request', count, unit, x.ledger, 'fee', sent.get(ref))
    return ref
  }
  const ref = await request('XRP', '0.000002', 3600, 1)
  stage = 'review'
  const input = { kind: 'invoice', ref }
  const review = await reviewPayment(payer, input, active)
  const tx = review.tx
  fee(tx.Fee)
  assert.ok(
    tx.Amount === '2' && tx.Destination === a.account && tx.Account === b.account && tx.InvoiceID === ref
  )
  assert.ok(!tx.SendMax && !tx.Paths && !tx.Flags && tx.TransactionType === 'Payment')
  stage = 'pay'
  const job = await submitPayment(
    payer,
    input,
    review,
    active,
    async () => sent.size === 1,
    async (next) => {
      assert.ok(next.paymentJob.invoice === ref && sent.size === 1)
      sent.set(next.paymentJob.hash, Number(tx.Fee))
      payer = next
    }
  )
  stage = 'receipt'
  assert.equal(
    await read(async () => {
      const result = await checkPayment(payer, active, async (next) => {
        payer = next
      })
      return result === 'pending' ? null : result
    }),
    'valid'
  )
  await checkInvoice(issuer, ref, active, async (next) => {
    issuer = next
  })
  assert.equal(issuer.settled[ref].hash, job.hash)
  assert.deepEqual(issuer.settled[ref], payer.settled[ref])
  assert.equal(invoiceState(issuer, bill(issuer, ref)), 'billPaid')
  console.log('Matched receipts', issuer.settled[ref].ledger, 'fee', sent.get(job.hash))
  stage = 'duplicate'
  await assert.rejects(
    reviewPayment({ ...payer, settled: undefined }, input, active),
    (e) => e.reason === 'billPaid'
  )
  const usd = await request('RLUSD', '1', 86400, 3)
  stage = 'no trust line'
  await assert.rejects(
    reviewPayment(payer, { kind: 'invoice', ref: usd }, active),
    (e) => e.reason === 'payLine'
  )
  const last = await request('XRP', '0.000002', periods[0], 4)
  stage = 'expiry'
  const x = bill(payer, last)
  await pause(Math.min(x.event.ttl + 5, Math.max(0, x.date + x.event.ttl + 2 - rippleNow())) * 1000)
  assert.equal(invoiceState(payer, x), 'billExpired')
  await assert.rejects(
    reviewPayment(payer, { kind: 'invoice', ref: last }, active),
    (e) => e.reason === 'billExpired'
  )
  assert.equal(sent.size, 4)
  console.log(
    'PASS Testnet, same receipt, duplicate and missing RLUSD line blocked, expired request blocked, fees',
    [...sent.values()].reduce((a, b) => a + b, 0)
  )
}
try {
  await trial()
} catch (e) {
  console.error(
    'Stopped',
    stage,
    'prepared',
    sent.size,
    e.stack?.match(/(?:invoices-testnet.mjs|invoices.ts|payments.ts|transport.ts):\d+:\d+/)?.[0]
  )
  process.exitCode = 1
}
