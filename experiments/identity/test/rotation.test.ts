import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assemble, split } from '../../xrpl-transport/src/frames.ts'
import { Outbox } from '../../xrpl-transport/src/outbox.ts'
import { catchUp } from '../../xrpl-transport/src/reconnect.ts'
import type { Client } from 'xrpl'
import { buildPayment } from '../../xrpl-transport/src/payment.ts'
import { createBackup, fingerprint, restoreIdentity, transportWallet } from '../src/identity.ts'
import { openMessage, seal } from '../src/messages.ts'
import { advance, MessagingProfile } from '../src/rotation.ts'

const a = createBackup()
const b = createBackup()
const sender = await restoreIdentity(a)
const contact = { card: sender.card, pin: fingerprint(sender.card) }
const to = (await transportWallet(b)).classicAddress
const from = sender.card.account

test('rotation binds the address and both keys, rejects skipped epochs, substitution and replay', async () => {
  const profile = await MessagingProfile.create(to, contact)
  const before = await profile.current()
  const current = { card: before.card, epoch: 0 }
  const proof = await profile.rotate()
  const pin = fingerprint((await profile.current()).card)
  const after = await advance(current, proof, pin)
  assert.equal(after.card.account, to)
  assert.notEqual(after.card.signing, current.card.signing)
  assert.notEqual(after.card.encryption, current.card.encryption)
  await assert.rejects(advance(after, proof, pin))
  await assert.rejects(advance(current, { ...proof, epoch: 2 }, pin))
  await assert.rejects(advance(current, proof, fingerprint(before.card)))
  await assert.rejects(advance(current, { ...proof, signature: 'A'.repeat(86) }, pin))
  const newMessage = await seal(sender, { card: after.card, pin }, 'new')
  await assert.rejects(openMessage(before, contact, { from, to }, newMessage))
  await assert.rejects(openMessage({ ...before, card: after.card }, contact, { from, to }, newMessage))
  assert.equal((await profile.receive(newMessage)).text, 'new')
  profile.lock()
  assert.throws(() => profile.current(), /Locked/)
})

test('old epochs can read indexed events only, with clean recovery and a rewrapped archive', async () => {
  const profile = await MessagingProfile.create(to, contact)
  const { card } = await profile.current()
  const old = { card, pin: fingerprint(card) }
  const first = await seal(sender, old, 'first')
  await profile.receive(first)
  await assert.rejects(profile.receive(split(assemble(first))), /Duplicate/)
  const stale = await profile.archive(b)
  const { next } = await profile.rotate()
  await assert.rejects(profile.receive(await seal(sender, old, 'late')))
  const second = await seal(sender, { card: next, pin: fingerprint(next) }, 'second')
  await profile.receive(second)
  const archive = await profile.archive(b)
  profile.lock()
  await assert.rejects(MessagingProfile.restore(b, to, stale, 1))
  const data = assemble(archive)
  for (const s of [b.mnemonic, b.passphrase, from, to, contact.card.signing]) assert.ok(!data.includes(s))
  data[5] ^= 1
  await assert.rejects(MessagingProfile.restore(b, to, split(data)))
  await assert.rejects(MessagingProfile.restore(b, from, archive))
  await assert.rejects(MessagingProfile.restore({ ...b, passphrase: '' }, to, archive))
  await assert.rejects(MessagingProfile.restore({ ...b, mnemonic: '' }, to, archive))
  const restored = await MessagingProfile.restore(b, to, archive, 1)
  assert.equal((await restored.history(first)).text, 'first')
  assert.equal((await restored.history(second)).text, 'second')
  assert.equal(restored.contact.account, from)
  const changed = { ...b, passphrase: createBackup().passphrase }
  const renewed = await restored.archive(changed)
  restored.lock()
  await assert.rejects(MessagingProfile.restore(b, to, renewed))
  const reopened = await MessagingProfile.restore(changed, to, renewed, 1)
  assert.deepEqual((await reopened.current()).card, next)
  assert.equal((await reopened.history(first)).text, 'first')
  reopened.lock()
})

test('XV03 round trips and authenticated binary fields reject changes even with a fresh signature', async () => {
  const profile = await MessagingProfile.create(to, contact)
  const { card } = await profile.current()
  const peer = { card, pin: fingerprint(card) }
  for (const [bytes, n] of [[1, 1], [712, 1], [713, 2], [1934, 3], [5000, 6]]) {
    const frames = await seal(sender, peer, 'a'.repeat(bytes))
    assert.equal(assemble(frames).length, bytes + 256)
    assert.equal(frames.length, n)
    assert.equal((await profile.receive(frames.reverse())).text.length, bytes)
  }
  const frames = await seal(sender, peer, 'abc')
  for (const offset of [4, 16, 32, 64, 176]) {
    const bytes = assemble(frames).subarray(0, -64)
    bytes[offset] ^= 1
    const sig = await crypto.subtle.sign('Ed25519', sender.signer, bytes)
    await assert.rejects(profile.receive(split(Buffer.concat([bytes, Buffer.from(sig)]))))
  }
  profile.lock()
})

test('outbox verifies exact variable-size signed messages and archive, single claim, and validated receipt', async () => {
  const profile = await MessagingProfile.create(to, contact)
  const { card } = await profile.current()
  const frames = await seal(sender, { card, pin: fingerprint(card) }, 'a'.repeat(712))
  await profile.receive(frames)
  const index = await profile.archive(b)
  for (const [memo, wallet, dest] of [
    [frames[0], await transportWallet(a), to], [index[0], await transportWallet(b), from],
  ] as const) {
    const queue = new Outbox(':memory:')
    const tx = buildPayment(wallet.classicAddress, dest, 5, 123, '10', memo)
    const signed = wallet.sign(tx)
    const id = 'd'.repeat(32)
    queue.enqueue(id, signed, 123)
    assert.ok(queue.claim(id, 123) === signed.tx_blob)
    assert.throws(() => queue.claim(id, 123))
    const receipt = { hash: signed.hash, validated: true, ledger_index: 124, tx_json: tx,
      meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' } }
    const history = [receipt, { ...receipt, hash: '0'.repeat(64), tx_json: { ...tx, Sequence: 6, Memos: [] } }]
    const client = { request: async ({ account }: { account: string }) => ({
      result: { account, ledger_index_min: 124, ledger_index_max: 124, transactions: history },
    }) } as unknown as Client
    await catchUp(client, queue, id, '100-125', 124)
    assert.equal(queue.get(id).state, 'confirmed')
    assert.equal(queue.get(id).attempts, 1)
    queue.close()
  }
  profile.lock()
})
