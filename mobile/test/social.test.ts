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
import {
  setAlias,
  displayContact,
  needsPublicProfile,
  inspectContact,
  setHidden,
  conversations,
  link,
  encodeEvent,
  dismiss,
  short,
} from '../src/social.ts'
import { prepare, merge } from '../src/transport.ts'

import { avatarWallets, watchAddress } from '../src/nftWatch.ts'
import { avatarTokens, avatarRef, nftOwner, parseNFT, publicAvatarId, validNFT } from '../src/nfts.ts'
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

test('watched avatars bind a validated holder on one network and cannot become public pins', async () => {
  const a = await user()
  const holder = (await user()).account
  const watch = watchAddress('Testnet', holder)
  const watched = [
    watch,
    watch,
    watchAddress('Testnet', a.account),
    watchAddress('Mainnet', (await user()).account),
  ]
  assert.deepEqual(avatarWallets(watched, 'Testnet', a.account), [holder])
  const id = 'A'.repeat(64)
  const ref = avatarRef('w', id, holder, 'Testnet')
  assert.deepEqual(parseNFT(ref), { source: 'w', network: 'Testnet', address: holder, id })
  assert.equal(nftOwner(a.account, ref), holder)
  assert.throws(() => nftOwner(a.account, ref, 'Mainnet'))
  assert.throws(() => nftOwner(a.account, avatarRef('w', id, holder, 'Mainnet'), 'Testnet'))
  assert.equal(publicAvatarId(ref), undefined)
  for (const source of ['p', 'g'] as const) assert.equal(publicAvatarId(source + id), id)
  for (const invalid of [
    ref + 'A',
    ref.slice(1),
    ref.replace(holder, 'invalid'),
    ref.replace('wT', 'wX'),
    ref.replace(id, id.toLowerCase()),
  ])
    assert.equal(validNFT(invalid), false)
  let moved = false
  const read = () =>
    avatarTokens(
      async (method, params) => {
        assert.equal(method, 'account_nfts')
        assert.equal((params as { account: string }).account, holder)
        return {
          account: holder,
          ledger_index: 10,
          validated: true,
          account_nfts: moved ? [] : [{ NFTokenID: id, Issuer: a.account }],
        }
      },
      10,
      nftOwner(a.account, ref),
      'w',
      'Testnet'
    )
  assert.equal((await read())[0].id, id)
  moved = true
  assert.deepEqual(await read(), [])
})

test('external avatar survives encrypted storage and sharing without exposing the watch list', async () => {
  const a = await user(),
    b = await user(),
    holder = (await user()).account
  const nft = avatarRef('w', 'C'.repeat(64), holder, 'Testnet')
  const value = { ...persona, nft }
  const session = { key: randomBytes(32), proof: 'fixture' }
  const blob = encodeProfile(
    { ...a, persona: value, nftWatch: [watchAddress('Testnet', holder), watchAddress('Testnet', b.account)] },
    session,
    await random()
  )
  assert.ok(!blob.includes(holder))
  const saved = decodeProfile(blob, session)
  assert.deepEqual(saved.persona, value)
  const { q, row } = await payment(saved, b, { kind: 'profile', value })
  assert.ok(!q.blob.includes(Buffer.from(holder).toString('hex').toUpperCase()))
  const received = merge(pair(b, card(a)), [row], 110)
  assert.deepEqual(conversations(received)[0].persona, value)
  assert.equal(received.nftWatch, undefined)
})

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
// Simulate an encrypted profile saved by an earlier client.
const legacy = (p: Profile, body: string, title: string) => ({ ...p, contacts: [{ title, body }] })
test('only incoming shared profiles override public data, including empty bios and classic icons', async () => {
  const a = await user(), b = await user()
  const token = { id: 'A'.repeat(64), issuer: a.account }
  const pub = { sequence: 1, locator: token.id, fields: { name: 'Public', bio: 'Public bio' }, token }
  const outbound = await payment(b, a, update)
  const local = merge(pair(b, card(a)), [outbound.row], 110)
  const before = conversations(local)[0]
  assert.equal(needsPublicProfile(before), true)
  const fallback = displayContact(before, pub)
  assert.equal(fallback.name, 'Public')
  assert.equal(fallback.about, 'Public bio')
  assert.equal(fallback.avatar.publicToken, token)
  assert.equal(fallback.avatar.nft, undefined)
  assert.equal(displayContact(before).name, short(a.account))
  const shared = { name: 'Luna', bio: '', avatar: 0 }
  const incoming = await payment(a, b, { kind: 'profile', value: shared }, 2)
  const synced = merge(local, [incoming.row, outbound.row], 110)
  const after = conversations(synced)[0]
  assert.equal(needsPublicProfile(after), false)
  const view = displayContact(after, pub)
  assert.deepEqual(view, displayContact(after))
  assert.equal(view.name, 'Luna')
  assert.equal(view.about, '')
  assert.deepEqual(view.avatar, { account: a.account, index: 0, nft: undefined, publicToken: undefined })
  const alias = displayContact(conversations(setAlias(synced, a.account, 'Casa'))[0], pub)
  assert.equal(alias.name, 'Casa')
  assert.equal(alias.sharedName, 'Luna')
  assert.deepEqual(alias.avatar, view.avatar)
})

test('the newest private NFT and its own fallback icon win after replay and restart', async () => {
  const a = await user(), b = await user()
  const nft = avatarRef('w', 'C'.repeat(64), (await user()).account, 'Testnet')
  const later = { ...persona, name: 'Lago', bio: 'From a contact', avatar: 34, nft }
  const old = await payment(a, b, update)
  const next = await payment(a, b, { kind: 'profile', value: later }, 2)
  const current = merge(pair(b, card(a)), [next.row, old.row, next.row], 110)
  const session = { key: randomBytes(32), proof: 'fixture' }
  const restored = decodeProfile(encodeProfile(current, session, await random()), session)
  const token = { id: 'D'.repeat(64), issuer: a.account }
  const pub = { sequence: 2, locator: token.id, fields: { name: 'Public', bio: 'New public bio' }, token }
  for (const p of [current, restored, merge(restored, [old.row], 120)]) {
    const contact = conversations(p)[0]
    const result = displayContact(contact, pub)
    assert.equal(result.name, later.name)
    assert.equal(result.about, later.bio)
    assert.equal(result.avatar.nft, nft)
    assert.equal(result.avatar.index, later.avatar)
    assert.equal(result.avatar.publicToken, undefined)
    assert.deepEqual(result, displayContact(contact))
  }
})

test('wallet-local aliases survive profile updates and both names remain searchable', async () => {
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
  const named = legacy(p, a.account, 'Mi alias')
  assert.equal(conversations(named, 'alias').length, 1)
  assert.equal(conversations(named, 'vega')[0].name, 'Mi alias')
  const renamed = setAlias(named, a.account, '  Casa  ')
  assert.equal(conversations(renamed, 'casa')[0].persona?.name, 'Vega')
  assert.equal(renamed.contacts.length, 1)
  assert.equal(conversations(setAlias(renamed, a.account, ''), 'vega')[0].name, 'Vega')
  assert.throws(() => setAlias(named, a.account, 'x\u202ey'))
  assert.throws(() => setAlias(named, b.account, 'unknown'))
  assert.equal(conversations(legacy(named, a.account, ''), 'vega')[0].name, 'Vega')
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
  assert.deepEqual(
    full.letters.map((x) => x.text),
    ['trusted']
  )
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

test('profile avatar and name survive out-of-order sync across a legacy profile restart', async () => {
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
  const offline = legacy({ ...received, persona }, a.account, 'Contacto local')
  const session = { key: randomBytes(32), proof: 'mock' }
  const blob = encodeProfile(offline, session, await random())
  assert.ok(!blob.includes('Contacto local'))
  const restored = decodeProfile(blob, session)
  assert.deepEqual(restored.persona, persona)
  assert.equal(conversations(restored, 'LOCAL').length, 1)
  assert.deepEqual(restored.contacts, offline.contacts)
  const replayed = merge(restored, [prior, latest, prior], 102)
  assert.equal(replayed.letters.length, 2)
  assert.deepEqual(conversations(replayed, 'sol')[0].persona, newer)
  assert.equal(conversations(replayed, a.account)[0].name, 'Contacto local')
  assert.equal(conversations(legacy(replayed, a.account, ''))[0].name, 'Sol')
})

test('profile sends enforce Testnet limits, survive an offline restart and reconcile only once', async () => {
  const sender = await user()
  const receiver = await user()
  const peer = card(receiver)
  const local = legacy(pair(sender, peer), receiver.account, 'Private label')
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
  assert.deepEqual(
    completed.letters.map((letter) => letter.event),
    [update]
  )
  const recipient = merge(pair(receiver, card(sender)), [row, row], 101)
  assert.equal(conversations(recipient)[0].name, persona.name)
  assert.equal(conversations(recipient, 'Private label').length, 0)
  assert.equal(conversations(completed)[0].name, 'Private label')
  assert.equal(conversations(setAlias(completed, receiver.account, ''))[0].name, short(receiver.account))
})

test('local differences are tracked per recipient and removing the alias reveals the latest shared name', async () => {
  const a = await user(),
    b = await user(),
    c = await user()
  const local = { ...pair(pair(a, card(b)), card(c)), persona }
  const original = await payment(a, b, update)
  const before = merge(local, [original.row], 110)
  const status = (p: Profile, address = b.account) => conversations(p, address)[0].sharing
  assert.equal(status(before), 'profileCurrent')
  assert.equal(status(before, c.account), 'profilePrivate')
  for (const change of [{ name: 'Revised' }, { avatar: 1 }, { bio: 'New' }]) {
    const next = { ...before, persona: { ...persona, ...change } }
    assert.equal(status(next), 'profileChanged')
    const q = await prepare(next, card(b), { kind: 'profile', value: next.persona }, random, 2, 100, '10')
    assert.equal(status({ ...next, pending: q }), 'profilePending')
    assert.equal(status({ ...next, trouble: { ...q, state: 'expired' } }), 'profileFailed')
    const sent = { ...original.row, hash: q.hash, tx_json: decode(q.blob), ledger_index: 103 }
    const complete = merge({ ...next, pending: q }, [sent, original.row], 110)
    assert.equal(status(complete), 'profileCurrent')
    await assert.rejects(
      prepare(complete, card(b), { kind: 'profile', value: next.persona }, random, 3, 103, '10'),
      /already validated/
    )
    assert.equal(status(complete, c.account), 'profilePrivate')
    const received = merge(legacy(pair(b, card(a)), a.account, 'Private'), [sent, original.row, sent], 110)
    const thread = conversations(received)[0]
    assert.equal(thread.name, 'Private')
    assert.equal(conversations(setAlias(received, a.account, ''))[0].name, next.persona.name)
    assert.deepEqual(thread.persona, next.persona)
  }
})

test('verified block stops incoming and outgoing writes without losing local history', async () => {
  const { toggleBlock } = await import('../src/social.ts')
  const a = await user(),
    b = await user()
  const previous = await payment(a, b, 'before')
  const later = await payment(a, b, 'after', 2)
  const linked = merge(pair(b, card(a)), [previous.row], 110)
  const blocked = toggleBlock(linked, a.account)
  assert.deepEqual(merge(blocked, [later.row], 110).letters, linked.letters)
  await assert.rejects(prepare(blocked, card(a), update, random, 5, 100, '10'))
  const restored = toggleBlock(
    { ...blocked, coverage: { low: 100, high: 110, origin: true, gap: false } },
    a.account
  )
  assert.equal(restored.coverage, undefined)
  assert.equal(merge(restored, [previous.row, later.row], 110).letters.length, 2)
})

test('authenticated revisions preserve earlier versions, competing edits, and offline search', async () => {
  const { timeline, searchHistory, canEdit } = await import('../src/social.ts')
  const a = await user(),
    b = await user()
  const original = await payment(a, b, 'Original')
  const sender = merge(pair(a, card(b)), [original.row], 110)
  const edit = { kind: 'edit', previous: original.q.hash, text: 'Changed 🌙' } as const
  const change = await prepare(sender, card(b), edit, random, 2, 100, '10')
  const alt = await prepare(sender, card(b), { ...edit, text: 'Concurrent' }, random, 3, 100, '10')
  const row = (tx: typeof change) => ({
    ...original.row,
    hash: tx.hash,
    tx_json: decode(tx.blob),
    ledger_index: 100 + tx.sequence,
  })
  const updated = merge(sender, [row(change)], 110)
  await assert.rejects(prepare(updated, card(b), edit, random, 4, 100, '10'))
  await assert.rejects(prepare(pair(b, card(a)), card(a), edit, random, 4, 100, '10'))
  assert.equal(canEdit(edit.previous, '💬'.repeat(200)), false)
  const receiver = pair(b, card(a))
  const later = merge(receiver, [row(alt), row(change)], 110)
  assert.equal(timeline(later.letters).length, 0)
  const p = merge(later, [original.row, row(change)], 110)
  const view = timeline(p.letters)
  assert.equal(view.length, 1)
  assert.equal(view[0].text, edit.text)
  assert.equal(view[0].versions?.[0].text, 'Original')
  assert.equal(view[0].conflicts?.[0].text, 'Concurrent')
  assert.equal(p.letters[0].text, 'Original')
  assert.equal(searchHistory(view, 'cHaNgEd').length, 1)
  assert.equal(searchHistory(view, 'original').length, 0)
  assert.equal(conversations(p)[0].last?.text, edit.text)
  assert.equal(
    timeline([p.letters[0], { ...p.letters[1], from: b.account, to: a.account }])[0].text,
    'Original'
  )
})

test('scan identifies a saved profile, distinguishes wallet and own codes and never replaces conflicting keys', async () => {
  const a = await user(),
    b = await user(),
    c = await user()
  const code = publicCode(mine(b))
  assert.equal(inspectContact(a, code).kind, 'newQr')
  assert.equal(inspectContact(a, b.account).kind, 'walletQr')
  assert.equal(inspectContact(a, publicCode(mine(a))).kind, 'ownQr')
  assert.equal(inspectContact(a, code, c.account).kind, 'otherQr')
  const p = merge(pair(a, card(b)), [(await payment(b, a, update)).row], 110)
  const found = inspectContact(p, code)
  assert.equal(found.kind, 'existingQr')
  assert.equal(found.existing.name, persona.name)
  assert.equal(inspectContact(p, publicCode({ ...mine(c), account: b.account })).kind, 'changedQr')
  assert.deepEqual(p.peers, [card(b)])
  assert.equal(inspectContact({ ...a, blocked: [b.account] }, code).kind, 'contactBlocked')
  assert.throws(() => inspectContact(a, 'bad QR'))
})
test('hiding preserves verification and history across restart, silent new arrivals, explicit restore', async () => {
  const a = await user(),
    b = await user()
  const one = await payment(b, a, 'one'),
    two = await payment(b, a, 'two', 2)
  const p = merge(
    { ...pair(a, card(b)), coverage: { low: 1, high: 100, gap: false, origin: true } },
    [one.row],
    101
  )
  assert.equal(p.unread?.length, 1)
  const session = { key: randomBytes(32), proof: 'mock' }
  const hidden = decodeProfile(encodeProfile(setHidden(p, b.account, true), session, await random()), session)
  const history = merge(hidden, [one.row, two.row], 102)
  assert.equal(history.unread?.length, 0)
  assert.equal(history.letters.length, 2)
  const found = inspectContact(history, publicCode(mine(b)))
  assert.equal(found.kind, 'existingQr')
  assert.ok(found.existing.hidden)
  const visible = setHidden(history, b.account, false)
  assert.equal(conversations(visible)[0].hidden, false)
  assert.deepEqual(visible.peers, p.peers)
  assert.deepEqual(visible.letters, history.letters)
  assert.throws(() => setHidden({ ...p, pending: { ...one.q, to: b.account } }, b.account, true))
  assert.throws(() => setHidden(p, a.account, true))
})

test('read receipts are explicit, encrypted, tied to a delivery and never another chat bubble', async () => {
  const { readIndex, timeline, canAcknowledge } = await import('../src/social.ts')
  const a = await user(),
    b = await user(),
    c = await user()
  const msg = await payment(a, b, 'Hello')
  const p = merge(pair(b, card(a)), [msg.row], 102)
  const receipt = { kind: 'read', message: msg.q.hash } as const
  const tx = await prepare(p, card(a), receipt, random, 2, 102, '10')
  assert.equal(tx.to, a.account)
  assert.ok(!tx.blob.includes(msg.q.hash))
  await assert.rejects(prepare(pair(p, card(c)), card(c), receipt, random, 3, 103, '10'))
  const row = { ...msg.row, hash: tx.hash, tx_json: decode(tx.blob), ledger_index: 103 }
  const after = merge({ ...p, pending: tx }, [row, row], 104)
  assert.equal(after.pending, undefined)
  assert.equal(canAcknowledge(after, receipt.message, a.account), false)
  await assert.rejects(prepare(after, card(a), receipt, random, 3, 103, '10'))
  const sender = merge(pair(a, card(b)), [row, msg.row], 104)
  assert.equal(timeline(sender.letters).length, 1)
  assert.equal(readIndex(sender).get(receipt.message)?.hash, tx.hash)
  assert.equal(
    readIndex({ ...sender, letters: [sender.letters[0], { ...sender.letters[1], from: c.account }] }).size,
    0
  )
  assert.equal(
    readIndex({ ...sender, letters: [sender.letters[0], { ...sender.letters[1], ledger: 85 }] }).size,
    0
  )
  assert.throws(() => encodeEvent({ kind: 'read', message: 'invalid' }))
})
test('local concealment survives history replay and edits and can be undone without changing the ledger', async () => {
  const { hideMessage, timeline, hideKey } = await import('../src/social.ts')
  const a = await user(),
    b = await user()
  const msg = await payment(a, b, 'Original')
  const p = merge(pair(a, card(b)), [msg.row], 110)
  const hidden = hideMessage(p, p.letters[0], true)
  const edit = await prepare(
    hidden,
    card(b),
    { kind: 'edit', previous: msg.q.hash, text: 'Updated' },
    random,
    2,
    110,
    '10'
  )
  const q = merge(
    hidden,
    [msg.row, { ...msg.row, hash: edit.hash, tx_json: decode(edit.blob), ledger_index: 111 }],
    112
  )
  const current = timeline(q.letters)[0]
  assert.equal(hideKey(current), msg.q.hash)
  assert.equal(conversations(q)[0].concealed, true)
  const revealed = hideMessage(q, current, false)
  assert.equal(conversations(revealed)[0].concealed, false)
  assert.equal(revealed.letters, q.letters)
  assert.equal(current.text, 'Updated')
})
test('message audit only queries the exact validated payment and checks the serialized hash', async () => {
  const { messageActivity } = await import('../src/activity.ts')
  const a = await user(),
    b = await user(),
    msg = await payment(a, b, 'Hello')
  const letter = merge(pair(a, card(b)), [msg.row], 110).letters[0]
  const row = { ...msg.row, meta: { ...msg.row.meta, TransactionIndex: 1 } }
  const item = await messageActivity(
    async (cmd, params) => {
      assert.equal(cmd, 'tx')
      assert.deepEqual(params, { transaction: letter.hash, binary: false })
      return row
    },
    a.account,
    letter
  )
  assert.equal(item.hash, letter.hash)
  assert.equal(item.memos.length, 1)
  for (const r of [
    { ...row, validated: false },
    { ...row, ledger_index: 8 },
    { ...row, tx_json: { ...row.tx_json, Fee: '11' } },
    { ...row, hash: 'A'.repeat(64) },
  ])
    await assert.rejects(messageActivity(async () => r, a.account, letter))
})

test('automatic reads are opt-in, never replay the baseline, and yield to the message queue', async () => {
  const { trackReceipts, automaticPeer } = await import('../src/receipts.ts')
  const { markRead } = await import('../src/unread.ts')
  const { hideMessage, toggleBlock } = await import('../src/social.ts')
  const { directText } = await import('../src/outbox.ts')
  const a = await user(),
    b = await user()
  const initial = { ...pair(b, card(a)), coverage: { low: 1, high: 100, origin: true, gap: false } }
  const old = await payment(a, b, 'Old', 1)
  const first = await payment(a, b, 'One', 2)
  const second = await payment(a, b, 'Two', 3)
  const shared = await payment(a, b, update, 4)
  const rows = [shared.row, second.row, first.row, old.row, first.row]
  const baseline = { ...initial, autoReadAfter: 101 }
  const opened = merge(baseline, rows, 105)
  assert.equal(trackReceipts(initial, opened), opened)
  const p = markRead(trackReceipts(baseline, opened), a.account)
  const one = first.q.hash,
    two = second.q.hash
  assert.deepEqual(p.unread, [])
  assert.deepEqual(p.readCandidates, [one, two])
  assert.equal(automaticPeer(p, one)?.card.account, a.account)
  assert.equal(automaticPeer(p, shared.q.hash), undefined)
  assert.equal(automaticPeer({ ...p, mainnet: true }, one), undefined)
  assert.equal(automaticPeer({ ...p, autoReadAfter: undefined }, one), undefined)
  assert.equal(automaticPeer({ ...p, pending: second.q }, one), undefined)
  assert.equal(automaticPeer({ ...p, outbox: [directText(p, card(a), 'Priority')] }, one), undefined)
  assert.equal(automaticPeer(hideMessage(p, p.letters!.find((x) => x.hash === one)!, true), one), undefined)
  assert.equal(automaticPeer(toggleBlock(p, a.account), one), undefined)
  assert.equal(automaticPeer(setHidden(p, a.account, true), one), undefined)
  const receipt = await prepare(p, card(a), { kind: 'read', message: one }, random, 5, 105, '10')
  const row = { ...first.row, hash: receipt.hash, tx_json: decode(receipt.blob), ledger_index: 106 }
  const after = trackReceipts(p, merge(p, [row, ...rows], 106))
  assert.deepEqual(after.readCandidates, [two])
  assert.equal(automaticPeer(after, one), undefined)
  assert.equal(automaticPeer(after, two)?.card.account, a.account)
  const sender = merge(pair(a, card(b)), [second.row], 106)
  const edited = await payment(
    { ...a, letters: sender.letters },
    b,
    { kind: 'edit', previous: two, text: 'Edited' },
    7
  )
  assert.equal(trackReceipts(after, merge(after, [edited.row], 107)).readCandidates, undefined)
})
