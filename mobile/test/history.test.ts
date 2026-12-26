import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { generate, identify, type Profile } from '../src/core.ts'
import { history } from '../src/history.ts'
import { reconstruct, Mismatch } from '../src/recovery.ts'
import { mine, publicCode, parseCode, pair } from '../src/envelope.ts'
import { merge, prepare } from '../src/transport.ts'
import { watch } from '../src/watch.ts'

const active = () => true
const base = { account: 'test' } as Profile
const range = { low: 15, high: 500 }
test('accept unordered rows within a page and preserve the correct boundary', async () => {
  const page = async () => ({
    account: base.account,
    validated: true,
    ledger_index_min: 15,
    ledger_index_max: 500,
    transactions: [24, 69, 17].map((ledger_index) => ({ validated: true, ledger_index })),
  })
  const scan = await history(page, base, range, 'latest', active)
  assert.deepEqual(
    scan.rows.map((x) => x.ledger_index),
    [69, 24, 17]
  )
  assert.equal(scan.coverage.gap, true)
})
function fake(indices: number[], pageSize = 1) {
  const calls: any[] = []
  const call = async (command: string, q: any) => {
    assert.equal(command, 'account_tx')
    calls.push(q)
    const start = q.marker?.start ?? 0
    const all = indices
      .filter((x) => x >= q.ledger_index_min && x <= q.ledger_index_max)
      .sort((a, b) => (q.forward ? a - b : b - a))
    const transactions = all
      .slice(start, start + pageSize)
      .map((ledger_index) => ({ ledger_index, validated: true }))
    return {
      ...q,
      validated: true,
      transactions,
      marker: start + pageSize < all.length ? { start: start + pageSize } : undefined,
    }
  }
  return { calls, call }
}
test('descending history resumes across ledger boundaries after restart, including a split ledger', async () => {
  const { call, calls } = fake([16, 18, 21, 21, 21, 25, 56, 70, 83, 100])
  let p = base
  const seen = new Set<number>()
  for (let n = 0; n < 10; n++) {
    const result = await history(call, p, range, n ? 'older' : 'latest', active)
    for (const x of result.rows) seen.add(x.ledger_index)
    p = JSON.parse(JSON.stringify({ ...p, coverage: result.coverage }))
    if (!result.more) break
  }
  assert.deepEqual([...seen], [100, 83, 70, 56, 25, 21, 18, 16])
  assert.equal(p.coverage?.gap, true)
  assert.equal(calls[2].ledger_index_max, 83)
  assert.equal(calls[2].marker, undefined)
  const same = await history(call, p, range, 'latest', active)
  assert.equal(same.pages, 0)
  const added = fake([501, 502, 502, 503, 504, 527])
  const next = await history(added.call, p, { low: 15, high: 530 }, 'latest', active)
  assert.equal(next.coverage.high, 501)
  assert.equal(next.more, true)
  const resume = await history(
    added.call,
    { ...p, coverage: next.coverage },
    { low: 15, high: 540 },
    'latest',
    active
  )
  assert.equal(added.calls[2].ledger_index_min, 502)
  assert.equal(resume.coverage.high, 502)
  assert.equal(resume.coverage.low, p.coverage!.low)
})
test('reject incomplete coverage, invalid rows, repeated markers, rollback and session cancellation', async () => {
  const req = fake([22, 21, 20]).call
  for (const override of [
    { validated: false },
    { account: 'other' },
    { ledger_index_min: 16 },
    { ledger_index_max: 499 },
    { transactions: [{ validated: true, ledger_index: 13 }] },
    { transactions: [{ validated: false, ledger_index: 24 }] },
    { marker: { start: 1 } },
  ]) {
    await assert.rejects(
      history(async (c, q) => ({ ...(await req(c, q)), ...override }), base, range, 'latest', active)
    )
  }
  const p = { ...base, coverage: { ...range, origin: false, gap: true } }
  await assert.rejects(history(req, p, { low: 504, high: 514 }, 'latest', active))
  await assert.rejects(history(req, p, { low: 15, high: 499 }, 'latest', active))
  await assert.rejects(history(req, p, range, 'rebuild', () => false))
  assert.equal((await history(req, p, range, 'rebuild', active)).pages, 2)
})
test('cold recovery needs both phrases and verified public card, and never reads local history', async () => {
  const words = generate(randomBytes(48)),
    sender = await identify(generate(randomBytes(48))),
    recipient = await identify(words)
  const [a, b] = [sender, recipient].map((x) => parseCode(publicCode(mine(x))))
  const prepared = await prepare(pair(sender, b), b, 'Test chat', async () => randomBytes(48), 1, 46, '10')
  const rows = [
    {
      hash: prepared.hash,
      ledger_index: 48,
      validated: true,
      tx_json: decode(prepared.blob),
      meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1', TransactionIndex: 9 },
    },
    {
      ledger_index: 17,
      validated: true,
      meta: {
        TransactionResult: 'tesSUCCESS',
        AffectedNodes: [
          { CreatedNode: { LedgerEntryType: 'AccountRoot', NewFields: { Account: recipient.account } } },
        ],
      },
    },
  ]
  let calls = 0
  const read = async (p: Profile) => {
    calls++
    assert.equal(p.letters, undefined)
    assert.equal(p.pending, undefined)
    assert.equal(p.coverage, undefined)
    const batch = await history(
      async () => ({
        account: p.account,
        validated: true,
        ledger_index_min: 15,
        ledger_index_max: 500,
        transactions: rows,
      }),
      p,
      range,
      'latest',
      active
    )
    return {
      profile: { ...merge(p, batch.rows, range.high), coverage: batch.coverage },
      outcome: 'synced' as const,
      more: false,
      pages: 1,
    }
  }
  for (const bad of [
    { ...words, mnemonic: '' },
    { ...words, passphrase: '' },
    { ...words, passphrase: generate(randomBytes(48)).passphrase },
  ]) {
    await assert.rejects(
      reconstruct(bad, recipient.pin, a, active, () => {}, read),
      Mismatch
    )
  }
  await assert.rejects(reconstruct(words, recipient.pin, { ...a, pin: b.pin }, active, () => {}, read))
  assert.equal(calls, 0)
  const result = await reconstruct(words, recipient.pin, a, active, () => {}, read)
  assert.equal(result.letters.length, 1)
  assert.equal(result.letters[0].text, 'Test chat')
  assert.equal(result.coverage.origin, true)
  assert.equal(pair({ ...recipient, coverage: result.coverage }, a).coverage, undefined)
})
test('stream verifies network before subscribing, coalesces events, reconnects, stops on lock', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const real = globalThis.WebSocket
  const requests: any[] = [],
    sockets: any[] = []
  class Socket {
    constructor() {
      sockets.push(this)
    }
    send(s: string) {
      requests.push(JSON.parse(s))
    }
    close() {}
  }
  globalThis.WebSocket = Socket as any
  t.after(() => {
    globalThis.WebSocket = real
  })
  let reads = 0
  const stop = watch(
    'test',
    active,
    async () => {
      reads++
      return 'idle'
    },
    () => {}
  )
  const deliver = (x: any) => sockets.at(-1).onmessage({ data: JSON.stringify(x) })
  const info = (network_id: number) =>
    deliver({
      type: 'response',
      status: 'success',
      id: 1,
      result: { info: { network_id, validated_ledger: { age: 1, seq: 220 }, complete_ledgers: '1-220' } },
    })
  sockets[0].onopen()
  info(0)
  assert.deepEqual(
    requests.map((x) => x.command),
    ['server_info']
  )
  t.mock.timers.tick(1501)
  assert.equal(sockets.length, 2)
  sockets[1].onopen()
  info(1)
  assert.deepEqual(requests.at(-1).accounts, ['test'])
  deliver({ type: 'response', status: 'success', id: 2 })
  t.mock.timers.tick(1)
  await Promise.resolve()
  assert.equal(reads, 1)
  deliver({ type: 'transaction', validated: false })
  t.mock.timers.tick(800)
  await Promise.resolve()
  assert.equal(reads, 1)
  deliver({ type: 'transaction', validated: true })
  deliver({ type: 'transaction', validated: true })
  t.mock.timers.tick(401)
  await Promise.resolve()
  assert.equal(reads, 2)
  stop()
  deliver({ type: 'transaction', validated: true })
  t.mock.timers.tick(90000)
  await Promise.resolve()
  assert.equal(reads, 2)
  assert.equal(sockets.length, 2)
})
