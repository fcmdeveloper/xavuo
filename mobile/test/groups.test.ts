import { distribute, validPlan } from '../src/distribution.ts'
import { arrival, channelKey, groupCounts, markRead } from '../src/unread.ts'
import { listed, groupPeer, postPlan, rosterPlan } from '../src/groups.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { generate, identify, encodeProfile, decodeProfile, type Profile } from '../src/core.ts'
import { mine, parseCode, pair, publicCode } from '../src/envelope.ts'
import { conversations, encodeEvent, link, timeline } from '../src/social.ts'
import { merge, prepare } from '../src/transport.ts'
import {
  addChannel,
  setSpaceIcon,
  channelRoutes,
  channelEntries,
  hasChanges,
  addSpace,
  authorize,
  canPost,
  directory,
  incomingInvitations,
  grant,
  publication,
  respond,
  type GroupEvent,
  type Space,
} from '../src/groups.ts'

const rng = async () => randomBytes(48)
const user = async () => identify(generate(await rng()))
const card = (x: Profile) => parseCode(publicCode(mine(x)))
const get = (x: Profile) => directory(x).memberships[0]
async function fixture() {
  const a = await user(),
    b = await user()
  const s: Space = {
    owner: a.account,
    id: randomBytes(16).toString('hex'),
    name: 'Test Lake',
    description: 'Trial community',
    kind: 'community',
    channels: [
      { name: 'General', mode: 'talk' },
      { name: 'News', mode: 'news' },
    ],
  }
  return { a: addSpace(pair(a, card(b)), s), b: pair(b, card(a)), s }
}
async function transmit(a: Profile, b: Profile, event: GroupEvent, n: number) {
  const q = await prepare(a, card(b), event, rng, n, 100 + n, '10')
  const { Amount, ...tx } = decode(q.blob)
  const row = {
    hash: q.hash,
    ledger_index: 101 + n,
    validated: true,
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: Amount, TransactionIndex: n },
    tx_json: { ...tx, DeliverMax: Amount },
  }
  return { row, q, a: merge({ ...a, pending: q }, [row], 200), b: merge(b, [row], 200) }
}
async function joined() {
  const { a, b, s } = await fixture()
  const inv = await transmit(a, b, grant(s, 'member'), 1)
  const ok = await transmit(inv.b, inv.a, respond(get(inv.b), 'accept'), 2)
  return { a: ok.b, b: ok.a, s, inv, ok }
}
test('verified invitation needs an explicit response and replays privately outside the direct chat', async () => {
  const { a, b, s, inv, ok } = await joined()
  assert.equal(get(inv.b).status, 'invited')
  assert.equal(get(a).status, 'active')
  assert.deepEqual(get(a), get(b))
  assert.equal(a.pending, undefined)
  assert.equal(conversations(a)[0].last, undefined)
  assert.equal(timeline(a.letters!).length, 0)
  assert.ok(!inv.q.blob.includes(Buffer.from(s.name).toString('hex').toUpperCase()))
  assert.equal((inv.row.tx_json.Memos as any)[0].Memo.MemoData.length / 2, 947)
  const quarantined = merge({ ...b, letters: [], peers: [], listening: true }, [inv.row], 200)
  assert.equal(directory(quarantined).spaces.length, 0)
  assert.equal(get(link(quarantined, card(a), a.account)).status, 'invited')
  const clean = { ...a, letters: [], spaces: undefined }
  const replay = merge(clean, [ok.row, inv.row, ok.row], 200)
  assert.deepEqual(directory(replay).spaces, [s])
  assert.equal(get(replay).status, 'active')
  const pending = merge(clean, [{ ...inv.row, validated: false }, ok.row], 200)
  assert.equal(directory(pending).spaces.length, 0)
  assert.equal(directory(merge({ ...b, letters: [], blocked: [a.account] }, [inv.row], 200)).spaces.length, 0)
})
test('role and channel gates apply at signing and on historical replay', async () => {
  const { a, b, s } = await joined()
  const fail = publication(get(b), 'News', 'Unauthorized')
  await assert.rejects(transmit(b, a, fail, 3))
  await assert.rejects(transmit(b, a, grant(s, 'admin', get(b)), 3))
  const forged = { ...a.letters![1], hash: 'F'.repeat(64), event: fail }
  assert.deepEqual(directory({ ...a, letters: [...a.letters!, forged] }).posts, [])
  const talk = await transmit(b, a, publication(get(b), 'General', 'Private post'), 3)
  assert.equal(directory(talk.b).posts[0].body, 'Private post')
  const promoted = await transmit(talk.b, talk.a, grant(s, 'admin', get(talk.b)), 4)
  const news = await transmit(
    promoted.b,
    promoted.a,
    publication(get(promoted.b), 'News', 'Team announcement'),
    5
  )
  assert.equal(directory(news.b).posts.length, 2)
  const demoted = await transmit(news.b, news.a, grant(s, 'reader', get(news.b)), 6)
  await assert.rejects(transmit(demoted.b, demoted.a, publication(get(demoted.b), 'General', 'Blocked'), 7))
  const reply = await transmit(demoted.a, demoted.b, publication(get(demoted.a), 'News', 'For reader'), 7)
  assert.equal(directory(reply.b).posts.at(-1)?.body, 'For reader')
  for (const mode of ['news', 'talk'] as const) assert.equal(canPost('reader', mode), false)
})
test('revocation wins over simultaneous acceptance, rejoining needs a fresh invitation', async () => {
  const { a, b, inv, ok, s } = await joined()
  const revoked = await transmit(inv.a, inv.b, respond(get(inv.a), 'remove'), 3)
  for (const reverse of [true, false]) {
    const remove = {
      ...revoked.row,
      ledger_index: 103,
      meta: { ...revoked.row.meta, TransactionIndex: reverse ? 1 : 3 },
    }
    const profile = merge({ ...b, letters: [] }, [ok.row, remove, inv.row], 200)
    assert.equal(get(profile).status, 'closed')
    assert.equal(directory(profile).spaces.length, 0)
  }
  const removed = await transmit(a, b, respond(get(a), 'remove'), 4)
  await assert.rejects(transmit(removed.a, removed.b, publication(get(a), 'General', 'stale'), 5))
  const again = await transmit(removed.a, removed.b, grant(s, 'reader', get(removed.a)), 5)
  await assert.rejects(transmit(again.b, again.a, respond(get(inv.b), 'accept'), 6))
  const declined = await transmit(again.b, again.a, respond(get(again.b), 'decline'), 6)
  assert.equal(get(declined.b).status, 'closed')
  assert.equal(get((await transmit(b, a, respond(get(b), 'leave'), 5)).b).status, 'closed')
})
test('new channels require an updated signed grant and credentials survive encrypted restart', async () => {
  const { a, b, s } = await joined()
  const updated = addChannel(a, s, { name: 'Viajes', mode: 'talk' })
  assert.throws(() => addChannel(a, s, { name: 'general', mode: 'talk' }))
  assert.throws(() => addChannel(b, s, { name: 'Invalid', mode: 'talk' }))
  assert.throws(() => authorize(updated, b.account, publication(get(a), 'Viajes', 'Not yet')))
  const shared = await transmit(updated, b, grant(updated.spaces![0], 'member', get(a)), 3)
  const post = await transmit(shared.b, shared.a, publication(get(shared.b), 'Viajes', 'Test'), 4)
  const key = { key: randomBytes(32), proof: 'temporary' }
  const saved = encodeProfile(post.a, key, await rng())
  assert.ok(!saved.includes('Viajes'))
  assert.equal(directory(decodeProfile(saved, key)).posts[0].channel, 'Viajes')
  assert.throws(() => encodeEvent(grant({ ...s, name: 'A\u202eB' }, 'member')))
  assert.throws(() => encodeEvent(publication(get(b), 'General', '🌊'.repeat(120))))
  assert.throws(() => encodeEvent({ ...grant(s, 'member'), prior: 'bad' }))
})
test('one owner can grant independent roles to multiple verified contacts without disclosing the roster', async () => {
  const { a, b, s } = await joined()
  const c = pair(await user(), card(a))
  const next = pair(a, card(c))
  const admin = await transmit(next, c, grant(s, 'admin'), 4)
  const accepted = await transmit(admin.b, admin.a, respond(get(admin.b), 'accept'), 5)
  assert.equal(directory(accepted.b).memberships.length, 2)
  assert.equal(directory(accepted.a).memberships.length, 1)
  assert.equal(get(accepted.a).role, 'admin')
  assert.equal(get(b).role, 'member')
  assert.equal(merge(b, [admin.row, accepted.row], 200).letters.length, 2)
  await assert.rejects(transmit(accepted.a, accepted.b, respond(get(accepted.a), 'remove'), 6))
})

test('only verified incoming offers count once until response or cancellation', async () => {
  const { inv, ok, s } = await joined()
  assert.deepEqual(incomingInvitations(inv.a), [])
  assert.deepEqual(incomingInvitations(inv.b), [inv.q.hash])
  assert.deepEqual(incomingInvitations(merge(inv.b, [inv.row], 200)), [inv.q.hash])
  assert.deepEqual(incomingInvitations({ ...inv.b, blocked: [s.owner] }), [])
  assert.deepEqual(incomingInvitations({ ...inv.b, peers: [] }), [])
  assert.deepEqual(incomingInvitations(ok.a), [])
  const decline = await transmit(inv.b, inv.a, respond(get(inv.b), 'decline'), 2)
  assert.deepEqual(incomingInvitations(decline.a), [])
  const cancel = await transmit(inv.a, inv.b, respond(get(inv.a), 'remove'), 2)
  assert.deepEqual(incomingInvitations(cancel.b), [])
  const next = await transmit(cancel.a, cancel.b, grant(s, 'member', get(cancel.a)), 3)
  assert.deepEqual(incomingInvitations(next.b), [next.q.hash])
  const replay = merge({ ...next.b, letters: [] }, [next.row, inv.row, cancel.row, inv.row], 200)
  assert.deepEqual(incomingInvitations(replay), [next.q.hash])
  const hex = (inv.row.tx_json.Memos as any)[0].Memo.MemoData
  assert.equal(hex.slice(102, 110), '58563034')
  assert.equal(hex.slice(34, 38), '0001')
  assert.equal(hex.length, 1894)
})

test('a private group and a reverse community recover independently after removing an admin', async () => {
  const { a, b, s } = await fixture()
  const group: Space = { ...s, kind: 'group', channels: [s.channels[0]] }
  const inv = await transmit({ ...a, spaces: [group] }, b, grant(group, 'reader'), 1)
  const ok = await transmit(inv.b, inv.a, respond(get(inv.b), 'accept'), 2)
  const talk = addChannel(ok.b, group, { name: 'Routes', mode: 'talk' })
  const full = addChannel(talk, talk.spaces![0], s.channels[1])
  const update = await transmit(full, ok.a, grant(full.spaces![0], 'member', get(full)), 3)
  const post = await transmit(update.b, update.a, publication(get(update.b), 'Routes', 'One'), 4)
  const admin = await transmit(post.b, post.a, grant(full.spaces![0], 'admin', get(post.b)), 5)
  const stale = publication(get(admin.b), 'News', 'Late')
  authorize(admin.b, a.account, stale)
  const remove = await transmit(admin.a, admin.b, respond(get(admin.a), 'remove'), 6)
  assert.throws(() => authorize(remove.b, a.account, stale))
  // Even identical space identifiers are scoped to the verified owner.
  const community = { ...s, owner: b.account }
  const reverse = await transmit(addSpace(remove.b, community), remove.a, grant(community, 'member'), 7)
  const events = [reverse, remove, admin, post, update, ok, inv, post, inv].map((x) => x.row)
  const recovered = (p: Profile) => merge({ ...p, spaces: [], letters: [] }, events, 200)
  const owner = recovered(a),
    member = recovered(b)
  assert.deepEqual(directory(owner).spaces, [full.spaces![0], community])
  assert.deepEqual(directory(member).spaces, [community])
  assert.deepEqual(incomingInvitations(owner), [reverse.q.hash])
  assert.deepEqual(incomingInvitations(member), [])
  assert.equal(directory(owner).posts.length, 1)
  assert.throws(() => authorize(member, a.account, stale))
  assert.deepEqual(directory(merge(owner, events, 200)), directory(owner))
})

test('owner can compose without first picking a member and route only to active verified members', async () => {
  const { a, b, s, inv } = await joined()
  const routes = (p: Profile, channel = 'General') => channelRoutes(p, s, channel, directory(p).memberships)
  assert.equal(routes(inv.a).length, 0)
  for (const channel of ['General', 'News']) {
    const [{ link, to }] = routes(a, channel)
    assert.equal(to, b.account)
    const event = publication(link, channel, 'Owner post')
    const post = await transmit(a, b, event, 3)
    const queued = { ...a, pending: post.q }
    assert.deepEqual(channelEntries(queued, s, channel, directory(queued).posts), [post.q])
    for (const p of [post.a, post.b]) {
      const entries = channelEntries(p, s, channel, directory(p).posts)
      assert.equal(entries.length, 1)
      assert.equal(entries[0].hash, post.q.hash)
    }
  }
  assert.equal(routes({ ...a, blocked: [b.account] }).length, 0)
  assert.equal(routes({ ...a, peers: [] }).length, 0)
  assert.equal(routes(a, 'Undistributed').length, 0)
  const removed = await transmit(a, b, respond(get(a), 'remove'), 4)
  assert.equal(routes(removed.a).length, 0)
  const other = pair(await user(), card(a))
  const two = await transmit(pair(a, card(other)), other, grant(s, 'reader'), 5)
  const accepted = await transmit(two.b, two.a, respond(get(two.b), 'accept'), 6)
  assert.deepEqual(
    routes(accepted.b).map((r) => r.to),
    [b.account, other.account]
  )
})
test('icons preserve legacy grants, travel only with owner access updates and restore in ledger order', async () => {
  const { a, b, s, inv } = await joined()
  assert.equal(JSON.parse(encodeEvent(grant(s, 'member'))).length, 10)
  for (const bad of [-1, 6, 1.2]) assert.throws(() => setSpaceIcon(a, s, bad))
  assert.throws(() => setSpaceIcon(b, s, 3))
  const local = setSpaceIcon(a, s, 0)
  const icon = local.spaces![0]
  assert.equal(hasChanges(icon, get(a)), true)
  assert.equal(directory(b).spaces[0].avatar, undefined)
  const updated = await transmit(local, b, grant(icon, 'member', get(a)), 3)
  assert.equal(hasChanges(icon, get(updated.a)), false)
  assert.equal(directory(updated.b).spaces[0].avatar, 0)
  const newIcon = setSpaceIcon(updated.a, icon, 4)
  const changed = await transmit(newIcon, updated.b, grant(newIcon.spaces![0], 'member', get(updated.a)), 4)
  assert.equal(directory({ ...changed.a, spaces: [] }).spaces[0].avatar, 4)
  assert.equal(directory(merge(changed.b, [updated.row, inv.row], 200)).spaces[0].avatar, 4)
  assert.equal((changed.row.tx_json.Memos as any)[0].Memo.MemoData.length, 1894)
})

async function three() {
  const { a, b, s } = await joined()
  const c = pair(await user(), card(a))
  const offer = await transmit(pair(a, card(c)), c, grant(s, 'admin'), 3)
  const accept = await transmit(offer.b, offer.a, respond(get(offer.b), 'accept'), 4)
  const plan = rosterPlan(accept.b, s)
  assert.equal(plan.length, 2)
  const first = await transmit(accept.b, b, plan.find((d) => d.to === b.account)!.event, 5)
  const second = await transmit(first.a, accept.a, plan.find((d) => d.to === c.account)!.event, 6)
  assert.equal(rosterPlan(second.a, s).length, 0)
  return { a: second.a, b: first.b, c: second.b, s, first, second, initial: accept.b }
}
test('three people exchange a channel post with independent envelopes, a single bubble and no new direct contacts', async () => {
  const { a, b, c, s, second } = await three()
  assert.equal(listed(get(c)).length, 1)
  for (const p of [a, b, c]) {
    const plan = postPlan(p, s, 'General', 'Hello', randomBytes(16).toString('hex'))
    assert.equal(plan.length, 2)
    assert.equal(new Set(plan.map((x) => x.to)).size, 2)
    assert.ok(!plan.some((d) => d.to === p.account))
  }
  const plan = postPlan(b, s, 'General', 'Hello', 'a'.repeat(32))
  const one = await transmit(b, a, plan[0].event, 7)
  const two = await transmit(one.a, c, plan[1].event, 8)
  assert.equal(directory(two.b).posts.length, 1)
  assert.equal(two.b.peers?.length, 1)
  assert.equal(conversations(two.b).length, 1)
  assert.equal(channelEntries(two.a, s, 'General', directory(two.a).posts).length, 1)
  assert.equal(validPlan(one.a, plan.slice(1)), true)
  assert.equal(validPlan(one.a, plan), false)
  assert.ok(!two.q.blob.includes(Buffer.from('Hello').toString('hex').toUpperCase()))
  await assert.rejects(prepare(b, card(c), 'direct', rng, 9, 110, '10'))
  await assert.rejects(prepare(b, card(c), { kind: 'request' }, rng, 9, 110, '10'))
  assert.throws(() => postPlan(b, s, 'News', 'No', 'b'.repeat(32)))
  const news = postPlan(c, s, 'News', 'OK', 'b'.repeat(32))
  assert.equal(news.length, 2)
  const history = { ...c, letters: c.letters!.filter((l) => l.hash !== second.q.hash) }
  assert.equal(directory(merge(history, [two.row, second.row, two.row], 200)).posts.length, 1)
  assert.equal(groupPeer({ ...b, blocked: [a.account] }, c.account), undefined)
})
test('channel counters exclude our own messages, direct reads, unauthorized posts and duplicates', async () => {
  const { a, b, s } = await joined()
  const baseline = { ...b, coverage: { low: 1, high: 103, origin: true, gap: false } }
  const m = await transmit(a, baseline, publication(get(a), 'General', 'First'), 3)
  const n = await transmit(m.a, m.b, publication(get(m.a), 'News', 'Second'), 4)
  const p = merge(n.b, [m.row, n.row], 200)
  assert.deepEqual(p.groupUnread, [m.q.hash, n.q.hash])
  assert.equal(p.unread, undefined)
  assert.equal(n.a.groupUnread, undefined)
  assert.deepEqual(
    groupCounts(p, s),
    new Map([
      ['General', 1],
      ['News', 1],
    ])
  )
  assert.equal(markRead(p, a.account), p)
  const read = markRead(p, channelKey(s, 'General'))
  assert.deepEqual(merge(read, [m.row], 200).groupUnread, [n.q.hash])
  assert.deepEqual(markRead(read, channelKey(s, 'News')).groupUnread, [])
  assert.equal(merge(b, [m.row], 200).groupUnread, undefined)
  assert.equal(merge({ ...baseline, letters: [] }, [m.row], 200).groupUnread?.length, 0)
  const removed = await transmit(n.a, p, respond(get(n.a), 'remove'), 6)
  assert.deepEqual(removed.b.groupUnread, [])
})
test('updated membership stops routing to a removed member and rejects prior roster copies', async () => {
  const { a, b, c, s } = await three()
  const stale = postPlan(c, s, 'General', 'old', 'b'.repeat(32))
  const update = rosterPlan(a, s, c.account)
  assert.equal(update.length, 1)
  const patched = await transmit(a, b, update[0].event, 7)
  assert.equal(groupPeer(patched.b, c.account), undefined)
  const remaining = postPlan(patched.b, s, 'General', 'new', 'c'.repeat(32))
  assert.deepEqual(
    remaining.map((d) => d.to),
    [a.account]
  )
  const late = await transmit(c, patched.b, stale.find((d) => d.to === b.account)!.event, 8)
  assert.equal(directory(late.b).posts.length, 0)
})
test('foreground batch waits for validation, persists the remainder and resumes only unsent copies', async () => {
  const { a, b, c, s } = await three()
  const plan = postPlan(a, s, 'General', 'Queued', 'd'.repeat(32))
  const sent: string[] = []
  let profile = a,
    live = true,
    row: any
  const save = async (next: Profile) => {
    profile = next
  }
  const io = {
    pause: async () => {},
    sync: async (p: Profile) => ({
      profile: p.pending ? merge(p, [row], 200) : p,
      outcome: 'synced' as const,
      more: false,
      pages: 1,
    }),
    send: async (p: Profile, peer: any, event: any, _rng: any, _active: any, store: any) => {
      const delivery = await transmit(p, peer.card.account === b.account ? b : c, event, 8 + sent.length)
      row = delivery.row
      sent.push(peer.card.account)
      const next = { ...p, pending: delivery.q }
      await store(next)
      return next
    },
  }
  await distribute(
    a,
    plan,
    rng,
    () => live,
    save,
    () => {
      live = false
    },
    io
  )
  assert.equal(sent.length, 1)
  assert.ok(profile.pending)
  assert.equal(profile.groupQueue?.length, 2)
  const session = { key: randomBytes(32), proof: 'test' }
  const recovered = decodeProfile(encodeProfile(profile, session, await rng()), session)
  const ready = merge(recovered, [row], 200)
  assert.equal(ready.groupQueue?.length, 1)
  await distribute(
    ready,
    ready.groupQueue!,
    rng,
    () => true,
    save,
    () => {},
    io
  )
  assert.deepEqual(sent, [b.account, c.account])
  assert.equal(merge(profile, [row], 200).groupQueue, undefined)
  sent.length = 0
  await distribute(
    a,
    plan,
    rng,
    () => true,
    save,
    () => {},
    io
  )
  assert.deepEqual(sent, [b.account, c.account])
})
test('avatar color and symbol survive signed group and personal sharing', async () => {
  const { a, b, s } = await joined()
  const p = setSpaceIcon(a, s, 43)
  const result = await transmit(p, b, grant(p.spaces![0], 'member', get(a)), 3)
  assert.equal(get(result.b).space.avatar, 43)
  assert.equal(
    encodeEvent({ kind: 'profile', value: { name: 'Test', avatar: 43, bio: '' } }).trim(),
    JSON.stringify(['profile', 'Test', '', 43])
  )
  for (const index of [6, 16, 46, 50, -1]) assert.throws(() => setSpaceIcon(a, s, index))
})

test('visible channel plays selected tone once before its badge clears', async () => {
  const { a, b, s } = await joined()
  const initial = {
    ...b,
    alerts: { tone: 3, sound: true },
    coverage: { low: 1, high: 103, origin: true, gap: false },
  }
  const { b: incoming, row } = await transmit(a, initial, publication(get(a), 'General', 'Sound'), 4)
  assert.equal(arrival(initial, incoming), 3)
  const read = markRead(incoming, channelKey(s, 'General'))
  assert.deepEqual(read.groupUnread, [])
  assert.equal(arrival(read, merge(read, [row], 200)), 0)
  assert.equal(arrival(initial, { ...incoming, alerts: { sound: false } }), 0)
  assert.equal(arrival(undefined, incoming), 0)
})

test('same-ledger demotion and in-flight post replay by transaction index, regardless of arrival order', async () => {
  const { a, b, c, s } = await three()
  const demote = await transmit(a, b, grant(s, 'reader', get(b)), 7)
  const plan = postPlan(b, s, 'General', 'In flight', '7'.repeat(32))
  const post = await transmit(b, a, plan.find((x) => x.to === a.account)!.event, 8)
  const sameLedger = (index: number) => ({
    ...post.row,
    ledger_index: demote.row.ledger_index,
    meta: { ...post.row.meta, TransactionIndex: index },
  })
  for (const [index, accepted] of [
    [6, 1],
    [8, 0],
  ] as const) {
    const before = merge(a, [sameLedger(index), demote.row, sameLedger(index)], 200)
    const after = merge(merge(a, [demote.row], 200), [sameLedger(index)], 200)
    assert.deepEqual(directory(before), directory(after))
    assert.equal(directory(after).posts.length, accepted)
    const session = { key: randomBytes(32), proof: 'mock' }
    const restored = decodeProfile(encodeProfile(after, session, await rng()), session)
    assert.deepEqual(directory(restored), directory(after))
  }
  assert.equal(channelRoutes(demote.b, s, 'General', directory(demote.b).memberships).length, 0)
  assert.equal(validPlan(demote.b, plan), false)
  const next = rosterPlan(demote.a, s).find((x) => x.to === c.account)!
  const updated = await transmit(demote.a, c, next.event, 9)
  const stale = await transmit(b, updated.b, plan.find((x) => x.to === c.account)!.event, 10)
  assert.equal(directory(stale.b).posts.length, 0)
})

test('five identities recover two roster pages out of order after an encrypted restart, without partial sends', async () => {
  const { a, b, s } = await three()
  let owner = a
  for (const n of [7, 9]) {
    const member = pair(await user(), card(a))
    const invitation = await transmit(pair(owner, card(member)), member, grant(s, 'member'), n)
    owner = (await transmit(invitation.b, invitation.a, respond(get(invitation.b), 'accept'), n + 1)).b
  }
  const queue = rosterPlan(owner, s)
  assert.equal(queue.length, 8)
  const pages = queue.filter((d) => d.to === b.account)
  assert.equal(pages.length, 2)
  const first = await transmit(owner, b, pages[0].event, 11)
  assert.throws(() => postPlan(first.b, s, 'General', 'Incomplete', '1'.repeat(32)))
  assert.equal(rosterPlan(first.a, s).length, 7)
  const session = { key: randomBytes(32), proof: 'mock' }
  const restart = async (p: Profile) => decodeProfile(encodeProfile(p, session, await rng()), session)
  const second = await transmit(await restart(first.a), await restart(first.b), pages[1].event, 12)
  const late = merge(b, [second.row, second.row], 200)
  assert.equal(groupPeer(late, listed(get(b))[0].card.account), undefined)
  assert.throws(() => postPlan(late, s, 'General', 'Missing first page', '3'.repeat(32)))
  const restored = merge(await restart(late), [first.row, second.row, first.row], 200)
  assert.deepEqual(directory(restored), directory(second.b))
  const plan = postPlan(restored, s, 'General', 'All four', '2'.repeat(32))
  assert.equal(plan.length, 4)
  assert.equal(new Set(plan.map((d) => d.to)).size, 4)
  assert.ok(plan.every((x) => x.to !== b.account))
  assert.equal(restored.peers?.length, 1)
  assert.equal(rosterPlan(second.a, s).length, 6)
})

import { detailsPlan } from '../src/groups.ts'
import { tally } from '../src/polls.ts'
import { room, propose, enroll, sealPost, openPost, archive, restoreHistory } from '../src/epochs.ts'
import { validPersona } from '../src/social.ts'
import { readNFTs, thumbnail, nftOwner } from '../src/nfts.ts'
import { recent } from '../src/recent.ts'

test('bounded recent history pages preserve the anchor when new messages arrive', () => {
  const data = Array.from({ length: 62 }, (_, i) => ({ hash: String(i) }))
  const first = recent(data)
  assert.equal(first.items[0].hash, '38')
  assert.equal(first.items.length, 24)
  const older = recent([...data, { hash: '62' }], first.older)
  assert.equal(older.items[0].hash, '14')
  assert.equal(older.items.at(-1)?.hash, '62')
  assert.equal(recent(data, older.older).older, undefined)
  assert.deepEqual(recent([]).items, [])
})
test('NFT ownership is paged on a single validated ledger and never follows a URI', async () => {
  const { a, b } = await joined()
  const token = {
    NFTokenID: 'A'.repeat(64),
    Issuer: b.account,
    URI: Buffer.from('ipfs://unused').toString('hex'),
  }
  const page = {
    validated: true,
    ledger_index: 10,
    account: a.account,
    account_nfts: [token],
    marker: 'next',
  }
  let n = 0
  const tokens = await readNFTs(
    async (method, args) => {
      assert.equal(method, 'account_nfts')
      assert.equal((args as { ledger_index: number }).ledger_index, 10)
      return ++n === 1
        ? page
        : { ...page, marker: undefined, account_nfts: [token, { ...token, NFTokenID: 'B'.repeat(64) }] }
    },
    a.account,
    10
  )
  assert.equal(tokens.length, 2)
  assert.equal(tokens[0].image, undefined)
  assert.equal(nftOwner(a.account, 'p' + token.NFTokenID), a.account)
  const img =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  assert.equal(thumbnail(Buffer.from(img).toString('hex')), img)
  for (const bad of [
    { account: b.account },
    { validated: false },
    { ledger_index: 11 },
    { account_nfts: [{ ...token, NFTokenID: 'short' }] },
    {},
  ])
    await assert.rejects(readNFTs(async () => ({ ...page, ...bad }), a.account, 10))
  const persona = { name: 'Lake', bio: '', avatar: 0, nft: 'p' + token.NFTokenID }
  assert.equal(validPersona(persona), true)
  assert.equal(validPersona({ ...persona, nft: 'https://unused' }), false)
  const q = await prepare(a, card(b), { kind: 'profile', value: persona }, rng, 3, 103, '10')
  assert.ok(!q.blob.includes(Buffer.from(persona.nft).toString('hex').toUpperCase()))
})
test('owner shares changes only with outdated members, resumes without changing permissions or roster', async () => {
  const { a, b, c, s } = await three()
  const updated = addChannel(a, s, { name: 'Route', mode: 'talk' })
  const profile = setSpaceIcon(updated, updated.spaces![0], 23, 'p' + 'A'.repeat(64))
  const next = profile.spaces![0]
  const plan = detailsPlan(profile, next)
  assert.equal(plan.length, 2)
  assert.ok(validPlan(profile, plan))
  assert.throws(() => detailsPlan(b, next))
  assert.equal(validPlan({ ...profile, blocked: [c.account] }, plan), false)
  const dest = plan[0].to === b.account ? b : c
  const first = await transmit(profile, dest, plan[0].event, 7)
  assert.deepEqual(get(first.b).roster, get(dest).roster)
  assert.equal(get(first.b).role, get(dest).role)
  assert.equal(get(first.b).space.nft, next.nft)
  assert.equal(get(first.b).space.avatar, 23)
  assert.equal(get(first.b).space.channels.length, 3)
  assert.equal(validPlan(first.a, plan), false)
  assert.ok(validPlan(first.a, plan.slice(1)))
  assert.equal(validPlan(setSpaceIcon(first.a, next, 1), plan.slice(1)), false)
  const second = await transmit(first.a, dest === b ? c : b, plan[1].event, 8)
  assert.equal(detailsPlan(second.a, next).length, 0)
  assert.equal(rosterPlan(second.a, next).length, 0)
  assert.equal(postPlan(second.a, next, 'Route', 'Hi', 'c'.repeat(32)).length, 2)
})
test('a ballot is a permitted encrypted post, with one latest vote per account and no replay inflation', async () => {
  const { a, b, s } = await joined()
  const entries = (p: Profile) => channelEntries(p, s, 'General', directory(p).posts)
  const plan = postPlan(a, s, 'General', 'Where?', '1'.repeat(32), ['poll', 'Lake', 'Sea'])
  assert.ok(validPlan(a, plan))
  const q = await transmit(a, b, plan[0].event, 3)
  const poll = tally(entries(q.b)).get(q.q.hash)!
  assert.deepEqual(poll.options, ['Lake', 'Sea'])
  const vote = (p: Profile, i: number) =>
    postPlan(p, s, 'General', '✓', String(i + 2).repeat(32), ['vote', poll.id, i])[0].event
  const first = await transmit(q.b, q.a, vote(q.b, 0), 4)
  const last = await transmit(first.a, first.b, vote(first.a, 1), 5)
  const repeated = merge(last.b, [first.row, last.row], 200)
  const votes = tally(entries(repeated)).get(q.q.hash)!.votes
  assert.equal(votes.size, 1)
  assert.equal(votes.get(b.account), 1)
  assert.throws(() => postPlan(b, s, 'News', 'No', '4'.repeat(32), ['poll', 'a', 'b']))
  assert.throws(() => postPlan(a, s, 'General', 'No', '4'.repeat(32), ['poll', 'a', 'A']))
  assert.throws(() => vote(b, 5))
})
test('signed MLS admission, ledger envelopes, removal and read-only history recovery across epochs', async () => {
  const path = '../../experiments/groups/epochs.mjs'
  const { operate } = await import(path)
  const { a, b, c, s } = await three()
  const bp = await propose(b, s, operate),
    cp = await propose(c, s, operate)
  const input = [room(bp, s).out, room(cp, s).out].join('\n')
  await assert.rejects(enroll(a, s, input.slice(0, -4), operate, rng))
  const owner = await enroll(a, s, input, operate, rng)
  await assert.rejects(enroll(owner, s, input, operate, rng))
  const code = room(owner, s).out!
  assert.ok(!code.includes(room(owner, s).live!.state))
  const member = await enroll(bp, s, code, operate, rng),
    guest = await enroll(cp, s, code, operate, rng)
  await assert.rejects(enroll(member, s, code, operate, rng))
  const first = await sealPost(member, s, 'General', 'Lake 1', 'a'.repeat(32), operate)
  assert.ok(validPlan(first.profile, first.plan))
  assert.equal(validPlan(member, postPlan(member, s, 'General', 'No downgrade', 'b'.repeat(32))), false)
  const sent = await transmit(first.profile, owner, first.plan[0].event, 7)
  const received = await openPost(sent.b, s, sent.q.hash, operate)
  assert.equal(await openPost(received, s, sent.q.hash, operate), received)
  const delivery = await transmit(sent.a, guest, first.plan[1].event, 8)
  const other = await openPost(delivery.b, s, delivery.q.hash, operate)
  const list = rosterPlan(received, s, c.account)
  const notified = await transmit(received, delivery.a, list[0].event, 9)
  const removal = await transmit(
    notified.a,
    other,
    respond(directory(notified.a).memberships.find((x) => x.member === c.account)!, 'remove'),
    10
  )
  await assert.rejects(sealPost(removal.a, s, 'General', 'No', 'c'.repeat(32), operate))
  const rotated = await enroll(removal.a, s, '', operate, rng, true)
  const commit = room(rotated, s).out!
  const survivor = await receiveCode(notified.b, s, joinFrames(frames(commit).join('\n')), operate, rng)
  await assert.rejects(enroll(removal.b, s, commit, operate, rng, true))
  await assert.rejects(enroll(survivor, s, commit, operate, rng, true))
  const second = await sealPost(rotated, s, 'General', 'Lake 2', 'd'.repeat(32), operate)
  const next = await transmit(second.profile, survivor, second.plan[0].event, 11)
  const opened = await openPost(next.b, s, next.q.hash, operate)
  await assert.rejects(
    operate({
      ...room(other, s).live,
      op: 'open',
      me: c.account,
      sender: a.account,
      wire: (second.plan[0].event as any).body,
    })
  )
  const backup = await archive(opened, s, rng)
  const restored = restoreHistory(b, s, backup)
  assert.equal(room(restored, s).live, undefined)
  assert.equal(Object.keys(room(restored, s).history!).length, 2)
  assert.ok(JSON.stringify(restored.rooms).includes('Lake 2'))
  assert.deepEqual(restoreHistory(restored, s, backup).rooms, restored.rooms)
  assert.deepEqual(restoreHistory(opened, s, backup).rooms, opened.rooms)
  assert.throws(() => restoreHistory(c, s, backup))
  assert.throws(() => restoreHistory(b, { ...s, id: 'b'.repeat(32) }, backup))
  assert.throws(() => restoreHistory(b, s, backup.slice(0, -12)))
})

import { frames, joinFrames } from '../src/mlsQR.ts'
import { receiveCode, enrollmentStatus } from '../src/epochs.ts'
import qrcode from 'qrcode-generator'
test('an existing offer and the owner reply can be scanned without manual assembly', async () => {
  const path = '../../experiments/groups/epochs.mjs'
  const { operate } = await import(path)
  const { a, b, s } = await joined()
  const proposer = await propose(b, s, operate)
  const qr = (p: Profile) => {
    assert.equal(enrollmentStatus(p, s)?.shareable, true)
    const code = room(p, s).out!
    const parts = frames(code)
    assert.ok(parts.length > 1)
    for (const part of parts) {
      assert.ok(part.length <= 430)
      const symbol = qrcode(0, 'M')
      symbol.addData(part, 'Byte')
      symbol.make()
      assert.ok(symbol.getModuleCount() < 100)
    }
    assert.throws(() => joinFrames(parts.slice(1).join('\n')))
    assert.throws(() => joinFrames([...parts, parts[0]].join('\n')))
    assert.throws(() => joinFrames([...parts].reverse().join('\n')))
    assert.throws(() => joinFrames(parts.join('\n').replace('XVM1', 'XVM2')))
    return joinFrames(parts.join('\n'))
  }
  const offer = qr(proposer)
  assert.equal(offer, room(proposer, s).out)
  await assert.rejects(receiveCode(a, { ...s, id: 'f'.repeat(32) }, offer, operate, rng))
  const owner = await receiveCode(a, s, offer, operate, rng)
  const reply = qr(owner)
  const member = await receiveCode(proposer, s, reply, operate, rng)
  assert.equal(room(member, s).live!.group, room(owner, s).live!.group)
  assert.equal(room(member, s).pending, undefined)
  await assert.rejects(receiveCode(member, s, reply, operate, rng))
  await assert.rejects(receiveCode(owner, s, offer, operate, rng))
  assert.throws(() => frames('XVH1.backup!'))
  assert.throws(() => joinFrames('XVM1:invalid'))
})
test('the owner combines verified member codes across restarts and ignores duplicate scans', async () => {
  const path = '../../experiments/groups/epochs.mjs'
  const { operate } = await import(path)
  const { a, b, c, s } = await three()
  const one = await propose(b, s, operate),
    two = await propose(c, s, operate)
  const code = room(one, s).out!
  const part = await receiveCode(a, s, code, operate, rng)
  const again = await receiveCode(JSON.parse(JSON.stringify(part)), s, code, operate, rng)
  assert.deepEqual(enrollmentStatus(again, s)?.received, [b.account])
  assert.equal(room(again, s).live, undefined)
  const other = room(two, s).out!
  const bad = other.slice(0, -8) + 'AAAAAA=='
  await assert.rejects(receiveCode(again, s, bad, operate, rng))
  await assert.rejects(receiveCode({ ...again, blocked: [c.account] }, s, other, operate, rng))
  const owner = await receiveCode(again, s, other, operate, rng)
  assert.equal(room(owner, s).offers, undefined)
  assert.equal(room(owner, s).live?.people.length, 3)
  const reply = joinFrames(frames(room(owner, s).out!).join('\n'))
  for (const p of [one, two]) {
    const member = await receiveCode(p, s, reply, operate, rng)
    assert.equal(room(member, s).live?.group, room(owner, s).live?.group)
  }
})
