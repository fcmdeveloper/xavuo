import { InsufficientFunds, HighFee, cost, checkFunds } from '../src/cost.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { decodeProfile, encodeProfile, generate, identify, type Profile } from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import { merge, prepare, send, sync } from '../src/transport.ts'

const random = async () => randomBytes(48)
const active = () => true
test('persist before submit, ambiguous response, restart, identical retry, validation and deduplication', async (t) => {
  const a = await identify(generate(await random())),
    b = await identify(generate(await random()))
  const peer = parseCode(publicCode(mine(b))),
    p = pair(a, peer)
  let saved: Profile = p,
    seq = 400,
    sequence = 6,
    rows: any[] = []
  const blobs: string[] = []
  let failure = false,
    balance = '1000011'
  const real = globalThis.WebSocket
  t.after(() => {
    globalThis.WebSocket = real
  })
  globalThis.WebSocket = class {
    readyState = 1
    onopen!: () => void
    onmessage!: (e: any) => void
    onerror!: () => void
    constructor() {
      queueMicrotask(() => this.onopen())
    }
    close() {}
    send(data: string) {
      const { command, id, account, tx_blob } = JSON.parse(data)
      let result
      switch (command) {
        case 'server_info':
          result = { info: { network_id: 1, validated_ledger: { seq, age: 2 }, complete_ledgers: '1-999' } }
          break
        case 'server_state':
          result = { state: { validated_ledger: { seq, reserve_base: 1000000, reserve_inc: 200000 } } }
          break
        case 'account_info':
          result = {
            validated: true,
            ledger_index: seq,
            account_data: { Account: account, Sequence: sequence, Balance: balance, OwnerCount: 0 },
          }
          break
        case 'account_tx':
          result = {
            validated: true,
            account,
            ledger_index_min: 1,
            ledger_index_max: seq,
            transactions: rows,
          }
          break
        case 'fee':
          result = { drops: { open_ledger_fee: '10' } }
          break
        case 'submit':
          assert.equal(saved.pending?.blob, tx_blob)
          blobs.push(tx_blob)
          if (blobs.length === 1) return this.onerror()
          result = { engine_result: 'tesSUCCESS' }
          break
        case 'tx':
          if (failure) {
            result = {
              validated: true,
              hash: saved.pending?.hash,
              ledger_index: 405,
              meta: { TransactionResult: 'tecUNFUNDED_PAYMENT' },
            }
            break
          }
          return this.onmessage({
            data: JSON.stringify({ id, type: 'response', status: 'error', error: 'txnNotFound' }),
          })
        default:
          throw Error()
      }
      this.onmessage({ data: JSON.stringify({ type: 'response', id, status: 'success', result }) })
    }
  } as any
  balance = '1000010'
  let persisted = false
  await assert.rejects(
    send(p, peer, 'test', random, active, async () => {
      persisted = true
    }),
    InsufficientFunds
  )
  assert.equal(persisted, false)
  assert.equal(blobs.length, 0)
  balance = '1000011'
  await assert.rejects(prepare(p, peer, 'test', random, 1, 400, '101'))
  await assert.rejects(
    send(p, peer, 'test', random, active, async () => {
      throw Error('storage')
    })
  )
  assert.equal(blobs.length, 0)
  const session = { key: randomBytes(32), proof: 'mock-device' }
  const restore = (encrypted: string) => decodeProfile(encrypted, session)
  let snapshot = ''
  await send(p, peer, 'test', random, active, async (next) => {
    snapshot = encodeProfile(next, session, await random())
    saved = restore(snapshot)
  })
  // Discard the submitting client's state before reconciling the lost response.
  assert.ok(!snapshot.includes(saved.pending!.blob))
  assert.throws(() => decodeProfile(snapshot, { ...session, key: randomBytes(32) }))
  saved = restore(snapshot)
  const pending = saved.pending!
  assert.equal(blobs.length, 1)
  assert.equal((await sync(saved, active)).outcome, 'pending')
  assert.equal(blobs.length, 1)
  await assert.rejects(prepare(saved, peer, 'second', random, 6, 400, '10'))
  const res = await sync(saved, active, true)
  assert.deepEqual(blobs, [pending.blob, pending.blob])
  assert.equal(res.outcome, 'pending')
  const row = {
    hash: pending.hash,
    tx_json: decode(pending.blob),
    meta: { delivered_amount: '1', TransactionResult: 'tesSUCCESS' },
    ledger_index: 401,
    validated: true,
  }
  seq = 402
  for (const fake of [
    { ...row, validated: false },
    { ...row, hash: '0'.repeat(64) },
    { ...row, meta: { delivered_amount: '0' } },
    { ...row, ledger_index: 404 },
    { ...row, tx_json: { ...row.tx_json, Destination: a.account } },
  ]) {
    assert.equal(merge(saved, [fake], seq).letters.length, 0)
  }
  rows = [row, row]
  const result = await sync(saved, active, true)
  assert.equal(result.profile.pending, undefined)
  assert.equal(result.profile.letters?.length, 1)
  assert.equal(result.profile.letters?.[0].text, 'test')
  const reopened = restore(encodeProfile(result.profile, session, await random()))
  assert.equal(reopened.pending, undefined)
  assert.equal(reopened.letters?.[0].id, pending.id)
  assert.equal(reopened.coverage?.high, seq)
  const replay = await sync(reopened, active, false, 'rebuild')
  assert.equal(replay.profile.letters?.length, 1)
  assert.equal(replay.profile.letters?.[0].hash, pending.hash)
  rows = []
  seq = 415
  sequence = 7
  assert.equal((await sync(saved, active, true)).outcome, 'pending')
  sequence = 6
  const expired = await sync(saved, active, true)
  assert.equal(expired.outcome, 'expired')
  assert.equal(expired.profile.trouble?.text, 'test')
  assert.equal(expired.profile.pending, undefined)
  failure = true
  const failed = await sync(saved, active)
  assert.equal(failed.outcome, 'failed')
  assert.equal(failed.profile.trouble?.hash, pending.hash)
  assert.equal(failed.profile.pending, undefined)
  assert.equal(failed.profile.letters?.length, 0)
  assert.equal(blobs.length, 2)

  await t.test('live sync admits one automatic receipt, preserves the next text and confirms both ends', async () => {
    const { automaticPeer } = await import('../src/receipts.ts')
    const { readIndex } = await import('../src/social.ts')
    const { directText, editOutbox, head, reconcileQueue } = await import('../src/outbox.ts')
    rows = [row, row]
    failure = false
    const sender = parseCode(publicCode(mine(a)))
    const recipient = {
      ...pair(b, sender),
      autoReadAfter: 400,
      coverage: { low: 1, high: 400, gap: false, origin: true },
    }
    assert.equal((await sync(recipient, active, false, 'rebuild')).profile.readCandidates, undefined)
    const received = (await sync(recipient, active)).profile
    const contact = automaticPeer(received, pending.hash)
    assert.ok(contact)
    assert.equal(blobs.length, 2)
    const text = directText(received, contact, 'Next')
    await send(received, contact, { kind: 'read', message: pending.hash }, random, active, async (next) => {
      saved = reconcileQueue(editOutbox(received, { add: text }), next)
      assert.ok(!saved.readCandidates?.includes(pending.hash))
      assert.equal(head(saved, a.account), undefined)
      saved = restore(encodeProfile(saved, session, await random()))
    })
    const receipt = saved.pending!
    assert.equal(blobs.length, 3)
    assert.equal(automaticPeer(saved, pending.hash), undefined)
    assert.equal(readIndex(reopened).size, 0)
    seq++
    const confirmed = { ...row, ledger_index: seq, hash: receipt.hash, tx_json: decode(receipt.blob) }
    rows = [confirmed, confirmed]
    const delivered = (await sync(saved, active)).profile
    assert.equal(head(delivered, a.account)?.text, 'Next')
    assert.equal(automaticPeer(delivered, pending.hash), undefined)
    const original = (await sync(reopened, active)).profile
    for (const end of [delivered, original]) assert.equal(readIndex(end).get(pending.hash)?.hash, receipt.hash)
    assert.equal(blobs.length, 3)
  })
})

test('locking after persistence leaves a recoverable signed message and prevents submission', async (t) => {
  const [a, b] = await Promise.all([identify(generate(await random())), identify(generate(await random()))])
  const peer = parseCode(publicCode(mine(b)))
  const session = { key: randomBytes(32), proof: 'mock-device' }
  const commands: string[] = []
  let unlocked = true
  let snapshot = ''
  const real = globalThis.WebSocket
  t.after(() => {
    globalThis.WebSocket = real
  })
  globalThis.WebSocket = class {
    readyState = 1
    onopen!: () => void
    onmessage!: (e: any) => void
    constructor() {
      queueMicrotask(() => this.onopen())
    }
    close() {}
    send(data: string) {
      const { command, id, account } = JSON.parse(data)
      commands.push(command)
      const result = {
        info: { network_id: 1, validated_ledger: { seq: 50, age: 1 }, complete_ledgers: '1-50' },
        validated: true,
        ledger_index: 50,
        state: { validated_ledger: { seq: 50, reserve_base: 1000000, reserve_inc: 200000 } },
        account_data: { Account: account, Sequence: 4, Balance: '2000000', OwnerCount: 1 },
        drops: { open_ledger_fee: '10' },
      }
      this.onmessage({ data: JSON.stringify({ type: 'response', id, status: 'success', result }) })
    }
  } as any
  await assert.rejects(
    send(
      pair(a, peer),
      peer,
      'Synthetic interruption',
      random,
      () => unlocked,
      async (next) => {
        snapshot = encodeProfile(next, session, await random())
        unlocked = false
      }
    ),
    /Locked/
  )
  assert.ok(!commands.includes('submit'))
  assert.ok(!snapshot.includes('Synthetic interruption'))
  const restored = decodeProfile(snapshot, session)
  assert.equal(restored.pending?.text, 'Synthetic interruption')
  assert.equal(restored.pending?.to, b.account)
  assert.equal(restored.pending?.last, 62)
  await assert.rejects(prepare(restored, peer, 'Second', random, 4, 50, '10'))
})
test('quotes count the transferred drop for each recipient and protect the full reserve', async () => {
  assert.equal(cost(3, '10'), 33n)
  assert.equal(cost(3, '100'), 303n)
  assert.throws(() => cost(1, '101'), HighFee)
  const call = async (cmd: string) =>
    cmd === 'server_state'
      ? { state: { validated_ledger: { seq: 55, reserve_base: 1000000, reserve_inc: 200000 } } }
      : cmd === 'fee'
        ? { drops: { open_ledger_fee: '10' } }
        : {
            ledger_index: 55,
            validated: true,
            account_data: { Account: 'a', Sequence: 4, OwnerCount: 2, Balance: '1400032' },
          }
  await assert.rejects(checkFunds(call, 'a', 55, 3), InsufficientFunds)
  assert.equal((await checkFunds(call, 'a', 55, 2)).fee, '10')
  await assert.rejects(checkFunds(call, 'a', 55, 1, '32'), InsufficientFunds)
})
