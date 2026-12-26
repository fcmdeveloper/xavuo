import assert from 'node:assert/strict'
import { test } from 'node:test'
import { argon2id } from '@noble/hashes/argon2.js'
import { entropyToMnemonic } from '@scure/bip39'
import { wordlist } from '@scure/bip39/wordlists/english.js'
import { assemble, split } from '../../xrpl-transport/src/frames.ts'
import { createBackup, financialAddress, fingerprint, restoreIdentity, transportWallet, type Identity } from '../src/identity.ts'
import { openMessage, seal } from '../src/messages.ts'

test('Argon2id matches RFC 9106 section 5.3', () => {
  const hash = argon2id(Buffer.alloc(32, 1), Buffer.alloc(16, 2), {
    p: 4, t: 3, m: 32, version: 19, dkLen: 32, key: Buffer.alloc(8, 3), personalization: Buffer.alloc(12, 4),
  })
  assert.equal(Buffer.from(hash).toString('hex'), '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659')
})

test('local v2 derivation vector is stable and roles are separated', async () => {
  const backup = {
    mnemonic: entropyToMnemonic(Buffer.alloc(32), wordlist),
    passphrase: entropyToMnemonic(Buffer.alloc(16, 255), wordlist),
  }
  const identity = await restoreIdentity(backup)
  const wallet = await transportWallet(backup)
  assert.equal(fingerprint(identity.card), '4968052b5c45477b9c12d62d06e70784de1862d473beb4ac157963bfcb2be343')
  assert.equal(identity.card.account, wallet.classicAddress)
  assert.equal(await financialAddress(backup), 'rfRN1HypWsFdBEvjsFNTnBcGByYrKyM6AZ')
  assert.notEqual(wallet.classicAddress, await financialAddress(backup))
  assert.notEqual(identity.card.signing, Buffer.from(wallet.publicKey.slice(2), 'hex').toString('base64url'))
  assert.notEqual(identity.card.encryption, identity.card.signing)
  assert.equal(identity.reader.extractable, false)
  assert.equal(identity.signer.extractable, false)
})

const a = createBackup()
const b = createBackup()
const alice = await restoreIdentity(a)
const bob = await restoreIdentity(b)
const stranger = await restoreIdentity(createBackup())
const peer = ({ card }: Identity) => ({ card, pin: fingerprint(card) })
const route = { from: alice.card.account, to: bob.card.account }

test('24 + 12 words, checksum, both secrets and expected identity required on recovery', async () => {
  assert.equal(a.mnemonic.split(' ').length, 24)
  assert.equal(a.passphrase.split(' ').length, 12)
  const pin = fingerprint(alice.card)
  for (const backup of [
    { ...a, mnemonic: '' }, { ...a, passphrase: '' }, { ...a, mnemonic: b.mnemonic },
    { ...a, passphrase: b.passphrase }, { ...a, passphrase: 'abandon '.repeat(12) },
  ]) await assert.rejects(restoreIdentity(backup, pin))
  assert.deepEqual((await restoreIdentity({ ...a, mnemonic: '  ' + a.mnemonic + '\n' }, pin)).card, alice.card)
})

test('both endpoints restore a message, a third key fails, no sender or route substitution', async () => {
  const text = 'á💬'.repeat(200)
  const frames = await seal(alice, peer(bob), text)
  const encrypted = assemble(frames)
  assert.equal(encrypted.includes(text), false)
  assert.ok(!encrypted.equals(assemble(await seal(alice, peer(bob), text))))
  const sent = await openMessage(await restoreIdentity(a), peer(bob), route, frames)
  const received = await openMessage(await restoreIdentity(b), peer(alice), route, frames.reverse())
  assert.ok(sent.text === text && sent.id === received.id && received.text === text)
  await assert.rejects(openMessage({ ...bob, reader: stranger.reader }, peer(alice), route, frames))
  await assert.rejects(openMessage(bob, peer(stranger), route, frames))
  await assert.rejects(openMessage(alice, peer(bob), { from: route.to, to: route.from }, frames))
  await assert.rejects(seal(alice, { ...peer(bob), card: stranger.card }, text), /changed/)
  await assert.rejects(seal(alice, peer(alice), text))
})

test('signature survives reframing and rejects altered bytes even after recomputing the public digest', async () => {
  const frames = await seal(alice, peer(bob), 'test')
  const data = assemble(frames)
  for (const index of [0, 4, 24, data.length - 65, data.length - 1]) {
    const altered = Buffer.from(data)
    altered[index] ^= 1
    await assert.rejects(openMessage(bob, peer(alice), route, split(altered)), /authentication/)
  }
  const wrong = { ...bob.card, signing: stranger.card.signing }
  await assert.rejects(openMessage({ ...bob, card: wrong }, peer(alice), route, frames), /authentication/)
  assert.equal((await openMessage(bob, peer(alice), route, split(data))).text, 'test')
})

test('even signed changes to GCM tag, AAD or suite are rejected', async () => {
  const data = assemble(await seal(alice, peer(bob), 'test', 'XV02'))
  for (const field of ['tag', 'aad', 'protected']) {
    const jwe = JSON.parse(data.subarray(4, -64).toString())
    jwe[field] = (jwe[field][0] === 'A' ? 'B' : 'A') + jwe[field].slice(1)
    const changed = Buffer.concat([data.subarray(0, 4), Buffer.from(JSON.stringify(jwe))])
    const signature = await crypto.subtle.sign('Ed25519', alice.signer, changed)
    const frames = split(Buffer.concat([changed, Buffer.from(signature)]))
    await assert.rejects(openMessage(bob, peer(alice), route, frames), /authentication/)
  }
})

test('encrypted Memo boundaries are byte-based and bounded to eight transactions', async () => {
  for (const [n, count] of [[246, 1], [247, 2], [1934, 4], [5000, 8]]) {
    const frames = await seal(alice, peer(bob), 'x'.repeat(n), 'XV02')
    assert.equal(frames.length, count)
    assert.equal(frames[0].length, 1019)
    assert.equal((await openMessage(bob, peer(alice), route, frames)).text.length, n)
  }
  for (const value of ['', '\ud800', '💬'.repeat(1251)]) await assert.rejects(seal(alice, peer(bob), value))
})
