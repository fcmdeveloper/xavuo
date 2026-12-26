import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { utf8 } from '@scure/base'
import {
  generate,
  identify,
  encodeProfile,
  decodeProfile,
  type Profile,
  type SocialEvent,
} from '../src/core.ts'
import { mine, pair, parseCode, publicCode, fingerprint } from '../src/envelope.ts'
import { conversations, link, encodeEvent, dismiss, setAlias } from '../src/social.ts'
import { prepare, merge } from '../src/transport.ts'

const random = async () => randomBytes(48)
const user = async () => identify(generate(await random()))
const card = (p: Profile) => parseCode(publicCode(mine(p)))
const request = { kind: 'request' } as const
const persona = { name: 'Luna', bio: 'Test 🌙', avatar: 4 }
const update = { kind: 'profile', value: persona } as const
async function payment(a: Profile, b: Profile, input: string | SocialEvent, sequence = 1) {
  const peer = card(b)
  const q = await prepare(pair(a, peer), peer, input, random, sequence, 100, '10')
  const { Amount, ...tx } = decode(q.blob)
  const row = {
    validated: true,
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' },
    hash: q.hash,
    ledger_index: 100 + sequence,
    tx_json: { ...tx, DeliverMax: Amount },
  }
  return { q, row }
}

test('unknown sender stays quarantined across restart until the matching card authenticates the frame', async () => {
  const a = await user(),
    b = { ...(await user()), listening: true },
    c = await user()
  const { row, q } = await payment(a, b, request)
  const inbox = merge(b, [row, row], 110)
  assert.equal(inbox.requests?.length, 1)
  assert.deepEqual(inbox.letters, [])
  assert.equal(inbox.peers, undefined)
  assert.equal(merge({ ...b, listening: false }, [row], 110).requests, undefined)
  const session = { key: randomBytes(32), proof: 'mock' }
  const restored = decodeProfile(encodeProfile(inbox, session, await random()), session)
  assert.throws(() => link(restored, card(c), a.account))
  const fake = { ...mine(c), account: a.account }
  assert.throws(() => link(restored, { card: fake, pin: fingerprint(fake) }, a.account))
  const linked = link(restored, card(a), a.account)
  assert.equal(linked.requests?.length, 0)
  assert.equal(linked.coverage, undefined)
  assert.deepEqual(
    merge(linked, [row, row], 110).letters.map((x) => x.event),
    [request]
  )
  assert.equal(merge({ ...pair(a, card(b)), pending: q }, [row], 110).pending, undefined)
  assert.throws(() => link(linked, card(a)))
  for (const bad of [
    { ...row, validated: false },
    { ...row, ledger_index: 111 },
    { ...row, hash: 'A'.repeat(64) },
    { ...row, meta: { ...row.meta, delivered_amount: '2' } },
    { ...row, tx_json: { ...row.tx_json, Account: c.account } },
  ])
    assert.equal(merge(b, [bad], 110).requests, undefined)
})
test('reject ignores earlier sequences and block suppresses new invitations', async () => {
  const a = await user(),
    b = { ...(await user()), listening: true }
  const { row } = await payment(a, b, request)
  const newer = (await payment(a, b, 'first message', 2)).row
  const p = merge(b, [row], 110),
    req = p.requests![0]
  assert.deepEqual(merge(dismiss(p, req, true), [row, newer], 110).requests, [])
  const rejected = dismiss(p, req)
  assert.deepEqual(merge(rejected, [row], 110).requests, [])
  const again = merge(rejected, [newer, row], 110)
  assert.equal(again.requests?.length, 1)
  assert.equal(link(again, card(a)).letters?.[0].text, 'first message')
})
test('private aliases override only the local label and profiles follow ledger order', async () => {
  const a = await user(),
    b = await user(),
    c = await user()
  const first = await payment(a, b, update)
  const next = { ...persona, name: 'Vega' }
  const second = await payment(a, b, { kind: 'profile', value: next }, 2)
  const text = encodeEvent(request)
  const literal = await payment(c, b, text, 3)
  const p = merge(pair(pair(b, card(a)), card(c)), [second.row, literal.row, first.row, first.row], 110)
  assert.equal(p.letters.length, 3)
  assert.equal(conversations(p)[0].last?.text, text)
  assert.equal(conversations(p)[0].last?.event, undefined)
  assert.equal(conversations(p, 'vega')[0].name, 'Vega')
  const named = setAlias(p, a.account, 'Mi alias')
  assert.deepEqual(conversations(named, 'alias')[0].persona, next)
  assert.equal(conversations(named, 'vega')[0].name, 'Mi alias')
  assert.equal(conversations(setAlias(named, a.account, ''), 'vega')[0].name, 'Vega')
  assert.equal(conversations(merge(pair(a, card(b)), [first.row], 110))[0].persona, undefined)
  assert.ok(!first.q.blob.includes(Buffer.from(persona.name).toString('hex').toUpperCase()))
})
test('bounded canonical events, no hidden fields, no control characters', () => {
  assert.equal(utf8.decode(encodeEvent(request)).length, utf8.decode(encodeEvent(update)).length)
  const value = { ...persona, alias: 'private' }
  assert.equal(encodeEvent({ kind: 'profile', value }), encodeEvent(update))
  for (const change of [
    { name: '' },
    { name: 'a\u202eb' },
    { avatar: 6 },
    { avatar: 0.5 },
    { bio: 'a'.repeat(101) },
  ])
    assert.throws(() => encodeEvent({ kind: 'profile', value: { ...persona, ...change } }))
})

test('pausing requests leaves verified chats readable and the quarantine stays bounded', async () => {
  const a = await user(),
    b = await user(),
    c = await user()
  const known = pair(b, card(c))
  const { row } = await payment(a, b, request)
  const chat = await payment(c, b, 'hello')
  const paused = merge({ ...known, listening: false }, [row, chat.row], 110)
  assert.equal(paused.requests, undefined)
  assert.equal(paused.letters[0].text, 'hello')
  const first = merge(known, [row], 110)
  const full = Array.from({ length: 32 }, (_, i) => ({ ...first.requests![0], from: 'fixture-' + i }))
  assert.equal(merge({ ...known, requests: full }, [row], 110).requests, full)
  assert.equal(merge(first, [row], 110).requests, first.requests)
})

test('a payment with a recomputed hash but an invalid account signature is never an invitation', async () => {
  const a = await user(),
    b = { ...(await user()), listening: true }
  const { q, row } = await payment(a, b, request)
  const { encode } = await import('ripple-binary-codec')
  const { createHash } = await import('node:crypto')
  const tx = decode(q.blob)
  const tampered = { ...tx, Sequence: 9 }
  const hash = createHash('sha512')
    .update(Buffer.from('54584E00' + encode(tampered), 'hex'))
    .digest('hex')
    .slice(0, 64)
    .toUpperCase()
  assert.equal(merge(b, [{ ...row, hash, tx_json: tampered }], 110).requests, undefined)
})

test('a full encrypted inbox survives restart, keeps trusted chats and refills after a decline', async (t) => {
  const recipient = await user()
  const friend = await user()
  const known = pair(recipient, card(friend))
  const senders = []
  for (let n = 0; n < 33; n++) senders.push(await user())
  // Exercise the largest supported single-Memo text from each distinct account.
  const rows = []
  for (const sender of senders) rows.push((await payment(sender, recipient, 'x'.repeat(712))).row)
  const chat = (await payment(friend, recipient, 'trusted')).row
  const full = merge(known, [...rows, chat, ...rows], 110)
  assert.equal(full.requests?.length, 32)
  assert.equal(new Set(full.requests?.map((x) => x.from)).size, 32)
  assert.deepEqual(full.letters.map((x) => x.text), ['trusted'])
  const session = { key: randomBytes(32), proof: 'p'.repeat(128) }
  const encrypted = encodeProfile(full, session, await random())
  const bytes = Buffer.byteLength(encrypted)
  t.diagnostic('Encrypted test profile with 32 requests and one chat: ' + bytes + ' bytes')
  assert.ok(bytes < 1024 * 1024)
  const restored = decodeProfile(encrypted, session)
  const first = restored.requests![0]
  const declined = dismiss(restored, first)
  const refilled = merge(declined, rows, 110)
  assert.equal(refilled.requests?.length, 32)
  assert.ok(!refilled.requests?.some((r) => r.from === first.from))
  assert.ok(refilled.requests?.some((r) => r.from === senders[32].account))
  const accepted = link(refilled, card(senders[32]), senders[32].account)
  const reread = merge(accepted, [rows[32], chat], 110)
  assert.equal(reread.requests?.length, 31)
  assert.equal(reread.letters.length, 2)
  assert.equal(reread.letters.find((x) => x.from === senders[32].account)?.text.length, 712)
})

test('offline alias and avatar survive profile revisions, out-of-order sync and removal of the alias', async () => {
  const a = await user()
  const b = await user()
  const peer = card(a)
  const first = await payment(a, b, update)
  const newer = { name: 'Sol', bio: 'Perfil de prueba', avatar: 2 }
  const second = await payment(a, b, { kind: 'profile', value: newer }, 2)
  // Both revisions in the same ledger, with the newer one encountered first.
  const prior = { ...first.row, ledger_index: 102, meta: { ...first.row.meta, TransactionIndex: 4 } }
  const latest = { ...second.row, meta: { ...second.row.meta, TransactionIndex: 5 } }
  const received = merge(pair(b, peer), [latest], 102)
  const offline = setAlias({ ...received, persona }, a.account, 'Contacto local')
  const session = { key: randomBytes(32), proof: 'mock' }
  const blob = encodeProfile(offline, session, await random())
  assert.ok(!blob.includes('Contacto local'))
  const restored = decodeProfile(blob, session)
  assert.deepEqual(restored.persona, persona)
  assert.equal(conversations(restored, 'LOCAL')[0].name, 'Contacto local')
  const replayed = merge(restored, [prior, latest, prior], 102)
  assert.equal(replayed.letters.length, 2)
  assert.deepEqual(conversations(replayed, 'sol')[0].persona, newer)
  assert.equal(conversations(replayed, a.account)[0].name, 'Contacto local')
  assert.equal(conversations(setAlias(replayed, a.account, ''))[0].name, 'Sol')
})

test('profile sends enforce Testnet limits, survive an offline restart and reconcile only once', async () => {
  const sender = await user()
  const receiver = await user()
  const peer = card(receiver)
  const local = setAlias(pair(sender, peer), receiver.account, 'Private label')
  const session = { key: randomBytes(32), proof: 'mock' }
  await assert.rejects(prepare(local, peer, update, random, 7, 100, '101'))
  const pending = await prepare(local, peer, update, random, 7, 100, '100')
  const tx = decode(pending.blob)
  assert.equal(tx.Account, sender.account)
  assert.equal(tx.Destination, receiver.account)
  assert.equal(tx.Amount, '1')
  assert.equal(tx.Fee, '100')
  assert.equal(tx.LastLedgerSequence, 112)
  const saved = encodeProfile({ ...local, pending }, session, await random())
  const restored = decodeProfile(saved, session)
  assert.equal(restored.pending?.blob, pending.blob)
  await assert.rejects(prepare(restored, peer, update, random, 8, 101, '10'))
  const row = {
    validated: true,
    hash: pending.hash,
    ledger_index: 101,
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' },
    tx_json: tx,
  }
  const completed = merge(restored, [row, row], 101)
  assert.equal(completed.pending, undefined)
  assert.deepEqual(completed.letters.map((letter) => letter.event), [update])
  const recipient = merge(pair(receiver, card(sender)), [row, row], 101)
  assert.equal(conversations(recipient)[0].name, persona.name)
  assert.equal(conversations(recipient, 'Private label').length, 0)
  assert.equal(conversations(completed)[0].name, 'Private label')
})
