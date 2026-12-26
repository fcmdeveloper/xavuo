import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import type { Profile } from '../src/core.ts'
// Load exactly the private policy module used by Metro. No sockets leave this test.
test('private builds confirm direct messages and isolate the optional automatic receipt budget', async (t) => {
  const original = globalThis.WebSocket
  const blobs: string[] = [],
    commands: string[] = []
  let networkId = 0,
    seq = 300,
    fee = '10',
    verified = true
  const closed = Math.floor(Date.now() / 1000) - 946684800
  globalThis.WebSocket = class {
    readyState = 1
    onopen!: () => void
    onmessage!: (v: any) => void
    constructor(url: string) {
      assert.match(url, /^wss:\/\/s[12]\.ripple\.com\/$/)
      queueMicrotask(() => this.onopen())
    }
    close() {}
    send(raw: string) {
      const { command, id, account, tx_blob } = JSON.parse(raw)
      commands.push(command)
      if (command === 'submit') blobs.push(tx_blob)
      const result = {
        info: { network_id: networkId, validated_ledger: { seq, age: 1 }, complete_ledgers: '1-' + seq },
        state: { validated_ledger: { seq, reserve_base: 1000000, reserve_inc: 200000 } },
        validated: command !== 'ledger' || verified,
        ledger_index: seq,
        ledger: { ledger_index: seq, close_time: closed },
        account_data: { Account: account, OwnerCount: 0, Balance: '1000101', Sequence: 5 },
        drops: { open_ledger_fee: fee },
        account_nfts: [],
        account,
      }
      this.onmessage({ data: JSON.stringify({ type: 'response', status: 'success', id, result }) })
    }
  } as any
  const hook = registerHooks({
    resolve(specifier, ctx, next) {
      return next(specifier === './privateMode.ts' ? './privateMode.enabled.ts' : specifier, ctx)
    },
  })
  t.after(() => {
    hook.deregister()
    globalThis.WebSocket = original
  })
  const { generate, identify } = await import('../src/core.ts')
  const { mine, pair, publicCode, parseCode } = await import('../src/envelope.ts')
  const { selectRuntime, privateMode, CancelledSpend } = await import('../src/realms.ts')
  const { network, send, merge } = await import('../src/transport.ts')
  const { watchNFTs } = await import('../src/nftWatch.ts')
  assert.equal(privateMode, true)
  t.after(() => selectRuntime())
  const rng = async () => randomBytes(48)
  const a = await identify(generate(await rng()), true),
    b = await identify(generate(await rng()), true)
  const peer = parseCode(publicCode(mine(b)), true)
  const sender = pair(a, peer),
    receiver = pair(b, parseCode(publicCode(mine(a)), true))
  const snapshots: Profile[] = []
  const active = () => true
  const deliver = () =>
    send(sender, peer, 'example', rng, active, async (p) => {
      assert.equal(blobs.length, 0)
      snapshots.push(p)
    })
  let prompts = 0
  selectRuntime(sender, async (spend) => {
    prompts++
    assert.deepEqual(spend, {
      account: a.account,
      destination: b.account,
      fee: '10',
      kind: 'text',
      text: 'example',
    })
    return false
  })
  networkId = 1
  await assert.rejects(deliver())
  assert.equal(prompts, 0)
  assert.deepEqual([...new Set(commands)], ['server_info'])
  networkId = 0
  const result = await watchNFTs({ network: 'Mainnet', address: b.account }, new AbortController().signal)
  assert.deepEqual(result.tokens, [])
  await assert.rejects(deliver(), CancelledSpend)
  assert.equal(prompts, 1)
  assert.equal(snapshots.length, 0)
  await assert.rejects(network(active, (call) => call('submit', { tx_blob: 'other' })))
  selectRuntime(sender, async () => {
    selectRuntime(receiver)
    return true
  })
  await assert.rejects(deliver(), CancelledSpend)
  assert.equal(blobs.length, 0)
  selectRuntime(sender, async () => {
    prompts++
    return true
  })
  await deliver()
  assert.equal(prompts, 2)
  assert.equal(blobs.length, 1)
  const pending = snapshots[0].pending!
  assert.equal(pending.blob, blobs[0])
  const tx = decode(pending.blob)
  assert.equal(tx.Destination, b.account)
  assert.equal(tx.Amount, '1')
  assert.equal(tx.Fee, '10')
  const row = {
    validated: true,
    hash: pending.hash,
    ledger_index: 301,
    tx_json: tx,
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' },
  }
  assert.equal(merge(receiver, [row], 301).letters![0].text, 'example')
  await assert.rejects(network(active, (call) => call('submit', { tx_blob: pending.blob })))
  assert.equal(blobs.length, 1)

  await t.test(
    'opt-in Mainnet receipts consume one durable slot before submission and nothing else is preapproved',
    async () => {
      const { configureReads, trackReceipts, readsEnabled, readsLeft, reserveRead } = await import(
        '../src/receipts.ts'
      )
      const { walletId } = await import('../src/realms.ts')
      const { sendAutomaticRead } = await import('../src/transport.ts')
      const { encodeProfile, decodeProfile } = await import('../src/core.ts')
      const id = walletId(receiver)
      const day = Math.floor(closed / 86400)
      const profile = configureReads(
        { ...receiver, coverage: { low: 1, high: 300, origin: true, gap: false } },
        id,
        300
      )
      const synced = trackReceipts(profile, merge(profile, [row], 301))
      assert.deepEqual(synced.readCandidates, [pending.hash])
      assert.equal(readsEnabled({ ...synced, realReadPermit: undefined }), false)
      assert.equal(readsEnabled({ ...synced, account: sender.account }), false)
      seq = 302
      let manual = 0
      selectRuntime(receiver, async () => {
        manual++
        return false
      })
      const session = { key: randomBytes(32), proof: 'device' }
      const committed: Profile[] = []
      const persist = async (next: Profile) => {
        assert.equal(blobs.length, 1)
        committed.push(decodeProfile(encodeProfile(next, session, await rng()), session))
      }
      const automatic = (p: Profile) => sendAutomaticRead(p, pending.hash, rng, active, persist)
      const disabled = configureReads(synced, id)
      await assert.rejects(automatic(disabled))
      await assert.rejects(automatic({ ...synced, readCandidates: [] }))
      await assert.rejects(automatic({ ...synced, blocked: [sender.account] }))
      await assert.rejects(automatic({ ...synced, realReadUsage: { wallet: id, day, used: 100 } }))
      verified = false
      await assert.rejects(automatic(synced))
      verified = true
      fee = '101'
      await assert.rejects(automatic(synced))
      fee = '100'
      await assert.rejects(
        sendAutomaticRead(synced, pending.hash, rng, active, async () => {
          throw Error('storage')
        })
      )
      assert.equal(blobs.length, 1)
      assert.equal(committed.length, 0)
      assert.equal(manual, 0)
      await automatic({ ...synced, realReadUsage: { wallet: id, day, used: 99 } })
      const saved = committed[0]
      assert.equal(manual, 0)
      assert.equal(blobs.length, 2)
      assert.equal(saved.pending?.blob, blobs[1])
      const payment = decode(blobs[1])
      assert.equal(payment.Amount, '1')
      assert.equal(payment.Fee, '100')
      assert.equal(payment.Destination, sender.account)
      assert.equal(payment.Account, receiver.account)
      assert.equal(readsLeft(saved), 0)
      assert.equal(readsLeft(saved, day - 1), 0)
      assert.equal(readsLeft(saved, day + 1), 100)
      const restarted = configureReads(configureReads(saved, id), id, 302)
      assert.equal(readsLeft(restarted), 0)
      const header = { validated: true, ledger_index: 303, ledger: { ledger_index: 303, close_time: closed } }
      assert.throws(() => reserveRead(restarted, header, 303))
      const tomorrow = closed + 86400
      assert.equal(
        reserveRead(
          restarted,
          { ...header, ledger: { ledger_index: 303, close_time: tomorrow } },
          303,
          (tomorrow + 946684800) * 1000
        ).used,
        1
      )
      await assert.rejects(automatic(saved))
      const peer = synced.peers![0]
      await assert.rejects(send(synced, peer, 'hello', rng, active, persist), CancelledSpend)
      await assert.rejects(
        send(synced, peer, { kind: 'read', message: pending.hash }, rng, active, persist),
        CancelledSpend
      )
      assert.equal(manual, 2)
      assert.equal(blobs.length, 2)
      const { configureInstant, instantPermit, usedToday } = await import('../src/instant.ts')
      const { sendQueued } = await import('../src/transport.ts')
      const { directText, editOutbox } = await import('../src/outbox.ts')
      const permitId = 'a'.repeat(32)
      const allow = (limit: number | null) => configureInstant(receiver, id, { id: permitId, limit })
      const queue = (p: Profile, text: string, batch?: string) =>
        editOutbox(p, { add: directText(p, p.peers![0], text, batch) })
      const writes: Profile[] = []
      const deliverQueued = (p: Profile) =>
        sendQueued(p, p.outbox![0], rng, active, async (next) => {
          writes.push(next)
        })
      assert.equal(instantPermit({ ...allow(null), account: sender.account }), undefined)
      const short = queue(allow(null), 'test')
      await assert.rejects(deliverQueued(configureInstant(short, id)), CancelledSpend)
      await assert.rejects(
        deliverQueued(configureInstant(short, id, { id: 'b'.repeat(32), limit: null })),
        CancelledSpend
      )
      await assert.rejects(
        send(short, short.peers![0], { kind: 'request' }, rng, active, persist),
        CancelledSpend
      )
      assert.equal(blobs.length, 2)
      await deliverQueued(short)
      assert.equal(usedToday(writes[0]), 1)
      assert.equal(blobs.length, 3)
      assert.equal(decode(blobs[2]).Amount, '1')
      fee = '10'
      const text = 'é'.repeat(600)
      await assert.rejects(deliverQueued(queue(allow(1), text, permitId)))
      verified = false
      await assert.rejects(deliverQueued(queue(allow(null), text, permitId)))
      verified = true
      assert.equal(blobs.length, 3)
      const long = queue(allow(2), text, permitId)
      await deliverQueued(long)
      assert.equal(blobs.length, 4)
      assert.equal(writes[1].pending?.event?.kind, 'fragment')
      const consumed = configureInstant(configureInstant(writes[1], id), id, { id: permitId, limit: 1 })
      assert.equal(usedToday(consumed), 1)
      assert.equal(manual, 5)
    }
  )
})
