import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { previewRows } from '../src/sendPreview.ts'
import { encodeProfile, decodeProfile, identify, generate, type Profile } from '../src/core.ts'
import { mine, parseCode, pair, publicCode } from '../src/envelope.ts'
import { directText, editOutbox, head, maxQueued, reconcileQueue, recipient } from '../src/outbox.ts'
import { switchWallet } from '../src/realms.ts'
import { merge, prepare } from '../src/transport.ts'
const rng = async () => randomBytes(48)
const fixture = async () => {
  const [a, b] = await Promise.all([0, 1].map(() => identify(generate(randomBytes(48)))))
  const peer = parseCode(publicCode(mine(b)))
  const p = pair(a, peer)
  return { p, peer, scope: b.account }
}
test('optimistic rows survive rapid taps and match only their own persisted ID', async () => {
  const { p, peer } = await fixture()
  const a = directText(p, peer, 'same'),
    b = directText(p, peer, 'same')
  assert.notEqual(a.id, b.id)
  assert.deepEqual(previewRows(undefined, [a, b]), [a, b])
  assert.deepEqual(previewRows([a], [a, b]), [a, b])
  assert.deepEqual(previewRows([a, b], [b]), [a, b])
  assert.throws(() => directText(p, peer, '   '))
  const saved = editOutbox(p, { add: a })
  assert.throws(() => editOutbox(saved, { add: a }))
})
test('three typed while signing, validation and restart: encrypted FIFO, one signed envelope and no duplicates', async () => {
  const { p, peer, scope } = await fixture()
  const items = ['primero 🔐', 'second phrase', 'second phrase'].map((text) => directText(p, peer, text))
  let saved = editOutbox(p, { add: items[0] })
  const session = { proof: 'mock', key: randomBytes(32) }
  const restart = (v: Profile) => {
    const encrypted = encodeProfile(v, session, randomBytes(48))
    assert.ok(!encrypted.includes(items[1].text))
    return decodeProfile(encrypted, session)
  }
  for (const [i, item] of items.entries()) {
    const start = saved
    assert.equal(head(start, scope)?.id, item.id)
    const q = await prepare(start, recipient(start, item), item.text, rng, 5 + i, 101 + i, '10')
    if (!i) saved = editOutbox(saved, { add: items[1] })
    const snapshot = { ...start, pending: q }
    assert.throws(() => reconcileQueue(saved, snapshot, 'other-id'))
    saved = restart(reconcileQueue(saved, snapshot, item.id))
    assert.equal(head(saved, scope), undefined)
    assert.throws(() => reconcileQueue(saved, snapshot, item.id))
    const record = {
      hash: q.hash,
      tx_json: decode(q.blob),
      ledger_index: 102 + i,
      validated: true,
      meta: { delivered_amount: '1', TransactionResult: 'tesSUCCESS' },
    }
    const latest = merge(saved, [record, record], 200)
    if (!i) saved = editOutbox(saved, { add: items[2] })
    saved = restart(reconcileQueue(saved, latest))
    assert.equal(saved.pending, undefined)
    assert.equal(saved.letters?.length, i + 1)
  }
  assert.deepEqual(
    saved.letters?.map((x) => x.text),
    items.map((x) => x.text)
  )
  assert.equal(saved.outbox, undefined)
})
test('paused entries block later messages until retry or discard, including after a failed validation', async () => {
  const { p, peer, scope } = await fixture()
  const a = directText(p, peer, 'first'),
    b = directText(p, peer, 'next')
  const saved = editOutbox(editOutbox(p, { add: a }), { add: b })
  const paused = editOutbox(saved, { id: a.id, action: 'pause' })
  assert.equal(head(paused, scope), undefined)
  assert.equal(head(editOutbox(paused, { id: a.id, action: 'resume' }), scope)?.id, a.id)
  assert.equal(head(editOutbox(paused, { id: a.id, action: 'drop' }), scope)?.id, b.id)
  const pending = await prepare(p, peer, a.text, rng, 1, 100, '10')
  const signed = reconcileQueue(saved, { ...saved, pending }, a.id)
  const failed = reconcileQueue(signed, {
    ...signed,
    pending: undefined,
    trouble: { ...pending, state: 'failed' },
  })
  assert.equal(head(failed, scope), undefined)
  assert.equal(failed.outbox?.[0].paused, true)
  assert.throws(() => reconcileQueue(saved, { ...saved, pending: { ...pending, to: p.account } }, a.id))
})
test('wallet switches, network changes, concurrent writes and changed contacts cannot redirect or replay queued messages', async () => {
  const { p, peer, scope } = await fixture()
  const a = directText(p, peer, 'unsent')
  const saved = editOutbox(p, { add: a })
  const switched = reconcileQueue(saved, switchWallet(p, 'Mainnet'))
  assert.equal(head(switched, scope), undefined)
  assert.throws(() => editOutbox(switched, { add: a }))
  assert.equal(head(switchWallet(switched, 'Testnet'), scope)?.id, a.id)
  assert.equal(head(saved, 'unrelated'), undefined)
  assert.throws(() => recipient({ ...p, blocked: [scope] }, a))
  assert.throws(() => recipient({ ...p, peers: [{ ...peer, pin: 'different' }] }, a))
  for (const key of ['paymentJob', 'publicJob', 'trustJob', 'vaultJob', 'pending', 'groupQueue']) {
    assert.equal(head({ ...saved, [key]: [{}] }, scope), undefined)
  }
  const empty = editOutbox(saved, { id: a.id, action: 'drop' })
  assert.equal(reconcileQueue(empty, saved).outbox, undefined)
  let full = p
  for (let i = 0; i < maxQueued; i++) full = editOutbox(full, { add: directText(p, peer, 'x') })
  assert.throws(() => editOutbox(full, { add: a }))
})
