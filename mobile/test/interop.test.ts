import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createBackup, restoreIdentity } from '../../experiments/identity/src/identity.ts'
import { openMessage, seal as labSeal } from '../../experiments/identity/src/messages.ts'
import { generate, identify } from '../src/core.ts'
import { activate, mine, open, seal, parseCode, publicCode, pair, maxBytes } from '../src/envelope.ts'

const entropy = async () => randomBytes(48)
test('XV03 ↔ jose, both wraps, clean restore and authenticated routing', async () => {
  const a = createBackup(),
    b = generate(await entropy())
  const [alice, bob, aliceLab, bobLab] = await Promise.all([
    identify(a),
    identify(b),
    restoreIdentity(a),
    restoreIdentity(b),
  ])
  const A = parseCode(publicCode(mine(alice))),
    B = parseCode(publicCode(mine(bob)))
  assert.deepEqual(A.card, aliceLab.card)
  const text = 'Criptografía 🔐 🫶🏼'
  const { frame, id } = await seal(alice, B, text, entropy)
  assert(!Buffer.from(frame).includes(text))
  const route = { from: alice.account, to: bob.account }
  for (const [own, contact] of [
    [aliceLab, B],
    [bobLab, A],
  ] as const)
    assert.deepEqual(await openMessage(own, contact, route, [Buffer.from(frame)]), { id, text })
  const [incoming] = await labSeal(bobLab, A, text)
  for (const [own, contact] of [
    [await identify(a), B],
    [bob, A],
  ] as const)
    assert.equal(open(own, contact, bob.account, alice.account, incoming).text, text)
  assert.throws(() => open(bob, A, bob.account, alice.account, frame))
  assert.throws(() => open(bob, { ...A, pin: B.pin }, alice.account, bob.account, frame))
  frame[100] ^= 1
  assert.throws(() => open(bob, A, alice.account, bob.account, frame))
  const full = await seal(alice, B, 'a'.repeat(maxBytes), entropy)
  assert.equal(full.frame.length, 1019)
  await assert.rejects(seal(alice, B, 'a'.repeat(maxBytes - 1) + '🌍', entropy))
  assert.throws(() => pair(alice, A))
  assert.throws(() => pair(pair(alice, B), B))
  assert.throws(() => parseCode(JSON.stringify(alice.keys)))
  const old = { ...bob, keys: undefined, notes: [{ title: 'n', body: 'x' }] }
  await assert.rejects(activate(old, a))
  await assert.rejects(activate(old, { ...b, passphrase: '' }))
  assert.deepEqual(await activate(old, b), { ...old, keys: bob.keys })
})
