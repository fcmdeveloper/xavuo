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
