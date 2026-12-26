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
