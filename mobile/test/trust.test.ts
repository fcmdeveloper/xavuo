import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { identify, generate } from '../src/core.ts'
import {
  openLine,
  canClose,
  rlusd,
  trustLimit,
  prepareLine,
  quoteLine,
  readLines,
  checkLine,
} from '../src/trust.ts'

const user = () => identify(generate(randomBytes(48)))
test('Testnet trust line is bound to issuer, limit, address, sequence and capped fee with No Ripple', async () => {
  const p = await user(),
    other = await user()
  const limit = trustLimit(p.account, rlusd.issuer, 'RLUSD', '100')
  assert.equal(limit.currency, rlusd.currency)
  for (const bad of ['', '0', '0.00', '-5', '1e6', '1.123456789', '1 2'])
    assert.throws(() => trustLimit(p.account, rlusd.issuer, 'RLUSD', bad))
  assert.throws(() => trustLimit(p.account, other.account, 'RLUSD', '5'))
  assert.throws(() => trustLimit(p.account, p.account, 'USD', '5'))
  assert.throws(() => trustLimit(p.account, other.account, 'XRP', '5'))
  const q = { account: p.account, sequence: 12, ledger: 200, fee: '10', limit, reserve: '200000' }
  const { job, blob } = prepareLine(p, q)
  const tx = decode(blob)
  assert.equal(tx.TransactionType, 'TrustSet')
  assert.equal(tx.Account, p.account)
  assert.deepEqual(tx.LimitAmount, limit)
  assert.equal(tx.Flags, 131072)
  assert.equal(tx.LastLedgerSequence, 212)
  assert.equal(tx.Destination, undefined)
  assert.equal(tx.Memos, undefined)
  assert.throws(() => prepareLine(p, { ...q, fee: '101' }))
  assert.throws(() => prepareLine({ ...p, trustJob: job }, q))
  const waiting = { ...p, trustJob: job }
  const record = {
    validated: true,
    hash: job.hash,
    ledger_index: 205,
    tx_json: tx,
    meta: { TransactionResult: 'tesSUCCESS' },
  }
  assert.equal(await checkLine(async () => record, waiting, 206, 10), 'valid')
  assert.equal(await checkLine(async () => ({ ...record, validated: false }), waiting, 206, 10), 'pending')
  assert.equal(await checkLine(async () => null, waiting, 213, 10), 'expired')
  assert.equal(await checkLine(async () => null, waiting, 213, 207), 'pending')
  await assert.rejects(
    checkLine(async () => ({ ...record, tx_json: { ...tx, Fee: '11' } }), waiting, 206, 10)
  )
})
test('trust line review reads one ledger, rejects duplicates, high fee and insufficient reserve', async () => {
  const p = await user()
  const limit = trustLimit(p.account, rlusd.issuer, 'RLUSD', '125.5')
  const line = { account: rlusd.issuer, currency: limit.currency, limit: '10', balance: '2' }
  let fee = '12',
    balance = '2000000',
    exists = false
  const reader = async (cmd: string, opts: any) => {
    if (cmd === 'server_state')
      return { state: { validated_ledger: { seq: 50, reserve_base: 1000000, reserve_inc: 200000 } } }
    if (cmd === 'fee') return { drops: { open_ledger_fee: fee } }
    assert.equal(opts.ledger_index, 50)
    if (cmd === 'account_info')
      return {
        validated: true,
        ledger_index: 50,
        account_data: { Account: opts.account, Balance: balance, OwnerCount: 0, Sequence: 55 },
      }
    assert.equal(cmd, 'account_lines')
    return { validated: true, account: opts.account, ledger_index: 50, lines: exists ? [line] : [] }
  }
  const quote = () => quoteLine(reader, p.account, limit, 49)
  assert.equal((await quote()).reserve, '200000')
  fee = '101'
  await assert.rejects(quote())
  fee = '10'
  balance = '1'
  await assert.rejects(quote())
  balance = '3000000'
  exists = true
  await assert.rejects(quote())
  const result = await readLines(
    async (_, opts: any) => ({
      validated: true,
      account: p.account,
      ledger_index: 50,
      lines: [line],
      marker: opts.marker ? undefined : 'more',
    }),
    p.account,
    50
  )
  assert.equal(result.length, 2)
})

test('Testnet closure reviews one specific zero-balance line and verifies the resulting ledger state', async (t) => {
  const p = await user()
  const before = {
    account: rlusd.issuer,
    currency: rlusd.currency,
    limit: '100',
    balance: '0',
    no_ripple: true,
  }
  const limit = { ...rlusd, value: '0' }
  let lines: any[] = [before]
  let flags = 0
  const read = async (cmd: string, opts: any = {}) => {
    if (cmd === 'server_state')
      return { state: { validated_ledger: { seq: 210, reserve_base: 1000000, reserve_inc: 200000 } } }
    if (cmd === 'account_info')
      return {
        validated: true,
        ledger_index: 210,
        account_data: { Account: opts.account, Balance: '100', OwnerCount: 1, Sequence: 7, Flags: flags },
      }
    if (cmd === 'fee') return { drops: { open_ledger_fee: '10' } }
    assert.equal(cmd, 'account_lines')
    assert.equal(opts.peer, rlusd.issuer)
    return { validated: true, account: p.account, ledger_index: opts.ledger_index, lines }
  }
  const quote = () => quoteLine(read, p.account, limit, 210, '100')
  await assert.rejects(quoteLine(read, p.account, limit, 210))
  const q = await quote()
  assert.equal(q.reserve, '0')
  const { blob, job } = prepareLine(p, q)
  const tx = decode(blob)
  assert.deepEqual(tx.LimitAmount, limit)
  assert.equal(tx.TransactionType, 'TrustSet')
  assert.equal(tx.Flags, 131072)
  assert.throws(() => prepareLine({ ...p, mainnet: true }, q))
  assert.throws(() => prepareLine(p, { ...q, closing: undefined }))
  await assert.rejects(
    openLine(
      p,
      q,
      () => true,
      async () => assert.fail(),
      async () => false
    ),
    /Authorization/
  )
  const check = () =>
    checkLine(
      async (cmd, opts) =>
        cmd === 'tx'
          ? {
              validated: true,
              tx_json: tx,
              meta: { TransactionResult: 'tesSUCCESS' },
              hash: job.hash,
              ledger_index: 211,
            }
          : read(cmd, opts),
      { ...p, trustJob: job },
      212,
      100
    )
  assert.equal(await check(), 'lineChanged')
  for (const changed of [
    { balance: '1' },
    { balance: '-1' },
    { balance: '1e-90' },
    { balance: 'N/A' },
    { freeze: true },
    { quality_in: 1 },
  ]) {
    lines = [{ ...before, ...changed }]
    assert.ok(!canClose(lines[0]))
    await assert.rejects(quote())
  }
  lines = [{ ...before, limit: '1' }]
  await assert.rejects(quote())
  lines = [before]
  flags = 0x00800000
  await assert.rejects(quote())
  flags = 0
  lines = [{ ...before, limit: '0' }]
  assert.equal(await check(), 'lineZero')
  lines = []
  await assert.rejects(quote())
  assert.equal(await check(), 'lineClosed')

  await t.test(
    'a deposit during authentication cancels closure before a signature is submitted',
    async (subtest) => {
      const original = globalThis.WebSocket
      subtest.after(() => {
        globalThis.WebSocket = original
      })
      let saved = false
      const submissions: string[] = []
      globalThis.WebSocket = class {
        readyState = 1
        onopen!: () => void
        onmessage!: (event: any) => void
        constructor() {
          queueMicrotask(() => this.onopen())
        }
        close() {}
        async send(raw: string) {
          const r = JSON.parse(raw)
          if (r.command === 'submit') submissions.push(r.tx_blob)
          const result =
            r.command === 'server_info'
              ? { info: { network_id: 1, validated_ledger: { seq: 210, age: 1 }, complete_ledgers: '1-210' } }
              : r.command === 'submit'
                ? {}
                : await read(r.command, r)
          this.onmessage({ data: JSON.stringify({ id: r.id, type: 'response', status: 'success', result }) })
        }
      } as any
      lines = [before]
      const store = async (next: typeof p) => {
        assert.equal(next.trustJob?.hash, job.hash)
        assert.equal(submissions.length, 0)
        saved = true
      }
      await assert.rejects(
        openLine(
          p,
          q,
          () => true,
          store,
          async () => {
            lines = [{ ...before, balance: '0.01' }]
            return true
          }
        ),
        /Line changed/
      )
      assert.equal(saved, false)
      assert.equal(submissions.length, 0)
      lines = [before]
      await openLine(
        p,
        q,
        () => true,
        store,
        async () => true
      )
      assert.ok(saved)
      assert.deepEqual(submissions, [blob])
    }
  )
})
