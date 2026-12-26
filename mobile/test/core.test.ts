import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { generate, identify, ledger, encodeProfile, decodeProfile } from '../src/core.ts'

test('matches the XAVUO v2 transport account and card fingerprint vector', async () => {
  const words = generate(new Uint8Array(48).fill(255, 32))
  const p = await identify(words)
  assert.equal(p.account, 'rPhPPDQdo4tqgqsn4qF4qG7AuPirWnZdZC')
  assert.equal(p.pin, '4968052b5c45477b9c12d62d06e70784de1862d473beb4ac157963bfcb2be343')
  await assert.rejects(identify({ ...words, passphrase: '' }))
  await assert.rejects(identify({ ...words, mnemonic: '' }))
})
test('device ciphertext is randomized and binds profile, key and device proof', async () => {
  const p = await identify(generate(randomBytes(48)))
  p.notes.push({ title: 'local-only', body: 'private marker' })
  const session = { key: randomBytes(32), proof: 'device' }
  const data = encodeProfile(p, session, randomBytes(48))
  assert.ok(!data.includes('private marker') && !data.includes(p.account))
  assert.deepEqual(decodeProfile(data, session), p)
  assert.notEqual(data, encodeProfile(p, session, randomBytes(48)))
  assert.throws(() => decodeProfile(data, { ...session, key: randomBytes(32) }))
  assert.throws(() => decodeProfile(data.replace('device', 'other'), { ...session, proof: 'other' }))
})
test('only verified fresh Testnet ledgers are shown', () => {
  const raw = (id: unknown, age = 1, ranges = '5-24') =>
    JSON.stringify({
      id: 1,
      status: 'success',
      result: { info: { network_id: id, validated_ledger: { seq: 24, age }, complete_ledgers: ranges } },
    })
  assert.equal(ledger(raw(1)), 24)
  for (const data of [raw(0), raw('1'), raw(null), raw(1, 46), raw(1, 0, '5-20'), '{}']) {
    assert.throws(() => ledger(data))
  }
})
