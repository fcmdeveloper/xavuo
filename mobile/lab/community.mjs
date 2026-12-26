// Shared by the offline regression and the explicitly opted-in Testnet run.
// Only the three throwaway profiles created here ever enter the transport.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { operate } from '../../experiments/groups/epochs.mjs'
import { generate, identify } from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import {
  addSpace,
  channelEntries,
  directory,
  grant,
  groupPeer,
  postPlan,
  respond,
  rosterPlan,
} from '../src/groups.ts'
import { distribute } from '../src/distribution.ts'
import {
  archive,
  enroll,
  openPost,
  propose,
  receiveCode,
  remembered,
  restoreHistory,
  room,
  sealPost,
  sessionMode,
} from '../src/epochs.ts'
import { frames, joinFrames } from '../src/mlsQR.ts'
import { tally } from '../src/polls.ts'

const entropy = async () => randomBytes(48)
const id = () => randomBytes(16).toString('hex')
const card = (p) => parseCode(publicCode(mine(p)))
const scan = (p, s) => joinFrames(frames(room(p, s).out).join('\n'))

export async function community(start) {
  const users = await Promise.all(Array.from({ length: 3 }, async () => identify(generate(await entropy()))))
  const [a, b, c] = users
  const s = {
    id: id(),
    owner: a.account,
    name: 'Lake',
    description: 'Synthetic',
    kind: 'community',
    channels: [
      { name: 'General', mode: 'talk' },
      { name: 'News', mode: 'news' },
    ],
  }
  const initial = [addSpace(pair(pair(a, card(b)), card(c)), s), pair(b, card(a)), pair(c, card(a))]
  const profiles = [...initial]
  const { active, send, read, finish } = await start(users.map((p) => p.account))
  const entries = (p) => channelEntries(p, s, 'General', directory(p).posts)
  const poll = (p) => {
    const result = tally(entries(p))
    assert.equal(result.size, 1)
    return result.values().next().value
  }
  const refresh = async (i) => {
    profiles[i] = await read(profiles[i])
  }
  const save = (i) => async (p) => {
    profiles[i] = p
  }
  async function single(i, j, event) {
    const p = profiles[i]
    const peer = groupPeer(p, profiles[j].account, event)
    assert.ok(peer)
    await send(p, peer, event, entropy, active, save(i))
    await refresh(i)
    await refresh(j)
  }
  async function batch(i, plan) {
    await distribute(profiles[i], plan, entropy, active, save(i), () => {}, {
      send,
      pause: async () => {},
      sync: async (p) => ({ profile: await read(p), more: false, outcome: 'synced' }),
    })
    await refresh(i)
    assert.ok(!profiles[i].pending && !profiles[i].groupQueue)
  }
  for (const i of [1, 2]) {
    await single(0, i, grant(s, i === 1 ? 'member' : 'admin'))
    await single(i, 0, respond(directory(profiles[i]).memberships[0], 'accept'))
  }
  await batch(0, rosterPlan(profiles[0], s))
  for (const i of [1, 2]) {
    await refresh(i)
    profiles[i] = await propose(profiles[i], s, operate)
    profiles[0] = await receiveCode(profiles[0], s, scan(profiles[i], s), operate, entropy)
  }
  for (const i of [1, 2])
    profiles[i] = await receiveCode(profiles[i], s, scan(profiles[0], s), operate, entropy)
  for (const p of profiles) assert.equal(room(p, s).live.epoch, '1')
  assert.throws(() => postPlan(profiles[1], s, 'News', 'No', id()))
  assert.equal(postPlan(profiles[2], s, 'News', 'OK', id()).length, 2)

  // Both writers advance their own MLS state before seeing the other's text.
  const sealed = await Promise.all(
    ['North', 'South'].map((text, i) => sealPost(profiles[i], s, 'General', text, id(), operate))
  )
  await Promise.all(
    sealed.map(({ profile, plan }, i) => {
      profiles[i] = profile
      return batch(i, plan)
    })
  )
  for (const i of [0, 1, 2]) {
    await refresh(i)
    assert.equal(entries(profiles[i]).length, 2)
    for (const x of entries(profiles[i])) {
      if (x.from !== profiles[i].account) profiles[i] = await openPost(profiles[i], s, x.hash, operate)
      assert.equal(remembered(profiles[i], s, x.event, x.from), x.from === a.account ? 'North' : 'South')
    }
  }
  await batch(0, postPlan(profiles[0], s, 'General', 'Route?', id(), ['poll', 'A', 'B']))
  await refresh(1)
  await batch(1, postPlan(profiles[1], s, 'General', '✓', id(), ['vote', poll(profiles[1]).id, 1]))
  for (const i of [0, 1, 2]) {
    await refresh(i)
    assert.deepEqual([...poll(profiles[i]).votes], [[b.account, 1]])
  }

  const link = directory(profiles[0]).memberships.find((x) => x.member === c.account)
  await batch(0, [
    ...rosterPlan(profiles[0], s, c.account),
    { to: c.account, event: respond(link, 'remove') },
  ])
  await refresh(1)
  await refresh(2)
  assert.equal(directory(profiles[2]).spaces.length, 0)
  assert.equal(sessionMode(profiles[0], s), 'stale')
  assert.equal(sessionMode(profiles[1], s), 'stale')
  profiles[0] = await enroll(profiles[0], s, '', operate, entropy, true)
  const commit = scan(profiles[0], s)
  profiles[1] = await receiveCode(profiles[1], s, commit, operate, entropy)
  await assert.rejects(receiveCode(profiles[2], s, commit, operate, entropy))
  for (const p of profiles.slice(0, 2)) assert.equal(room(p, s).live.epoch, '2')
  const after = await sealPost(profiles[0], s, 'General', 'East', id(), operate)
  assert.deepEqual(
    after.plan.map((x) => x.to),
    [b.account]
  )
  profiles[0] = after.profile
  await batch(0, after.plan)
  await refresh(1)
  const last = entries(profiles[1]).at(-1)
  profiles[1] = await openPost(profiles[1], s, last.hash, operate)
  assert.equal(remembered(profiles[1], s, last.event, last.from), 'East')

  // Rebuild using only the paired identity and XRPL history, then import twice.
  const backup = await archive(profiles[1], s, entropy)
  const rebuilt = await read(initial[1])
  const restored = restoreHistory(restoreHistory(rebuilt, s, backup), s, backup)
  assert.equal(sessionMode(restored, s), 'restore')
  assert.equal(Object.keys(room(restored, s).history).length, 2)
  assert.equal(entries(restored).length, 5)
  assert.deepEqual([...poll(restored).votes], [[b.account, 1]])
  const texts = entries(restored)
    .filter((x) => x.event.mls)
    .map((x) => remembered(restored, s, x.event, x.from))
  assert.deepEqual(texts.sort(), ['East', 'North', 'South'])
  const removed = await read(initial[2])
  assert.equal(directory(removed).spaces.length, 0)
  assert.ok(!removed.letters.some((x) => x.hash === last.hash))
  return finish()
}
