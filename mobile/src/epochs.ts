import { base64, base64urlnopad as url, utf8, hex } from '@scure/base'
import { ed25519 } from '@noble/curves/ed25519.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { gcm } from '@noble/ciphers/aes.js'
import type { Profile } from './core.ts'
import { fingerprint, type Entropy } from './envelope.ts'
import {
  individualMode,
  directory,
  listed,
  sameSpace,
  rosterPlan,
  postPlan,
  channelEntries,
  type Space,
  type GroupEvent,
} from './groups.ts'
import { randomId, wrapEpoch, unwrapEpoch } from './vault.ts'
type Package = { pub: string; priv: string }
type Session = {
  state: string
  group: string
  epoch: string
  people: string[]
  packages: string[]
  roster?: string
  revisions: string[]
}
type Archive = { key: string; messages: Record<string, { text: string; channel: string; from: string }> }
export type Room = {
  live?: Session
  pending?: Package
  out?: string
  used?: string[]
  offers?: Record<string, string>
  history?: Record<string, Archive>
}
export type Worker = (request: Record<string, unknown>) => Promise<any>
type SpaceId = Pick<Space, 'id' | 'owner'>
const key = (s: SpaceId) => s.owner + '.' + s.id
const bytes = utf8.decode
const hash = (s: string) => hex.encode(sha256(bytes(s)))
const epoch = (live: Session) => live.group + '.' + live.epoch
export const room = (p: Profile, s: SpaceId): Room => p.rooms?.[key(s)] ?? {}
function update(p: Profile, s: Space, next: Room): Profile {
  return { ...p, rooms: { ...p.rooms, [key(s)]: next } }
}
function check(x: unknown): asserts x {
  if (!x) throw Error('MLS')
}
export function membership(p: Profile, s: Space) {
  const links = directory(p).memberships.filter((l) => sameSpace(l.space, s) && l.status === 'active')
  const own = s.owner === p.account
  if (own) check(rosterPlan(p, s).length === 0)
  else
    check(
      links.length === 1 &&
        links[0].member === p.account &&
        (!links[0].roster || links[0].roster.pages === links[0].roster.parts.length)
    )
  const members = own
    ? links.map((l) => l.member)
    : [p.account, ...listed(links[0]).map((m) => m.card.account)]
  const people = [s.owner, ...members.sort()]
  check(people.length >= 2 && people.length <= 12 && !people.some((a) => p.blocked?.includes(a)))
  const revisions = people.map((a) => links.find((l) => l.member === a)?.revision ?? '')
  return { people, revisions, roster: links[0].roster?.epoch ?? '' }
}
function same(a: string[], b: string[]) {
  return a.length === b.length && a.every((x, i) => x === b[i])
}
function matches(p: Profile, s: Space, live: Session) {
  const { people, revisions, roster } = membership(p, s)
  check(live.roster === undefined || live.roster === roster)
  check(same(people, live.people) && revisions.every((r, i) => !r || live.revisions[i] === r))
}
const domain = 'XAVUO/testnet/MLS/1'
function sign(p: Profile, s: Space, kind: string, data: unknown) {
  const secret = base64.decode(p.keys!.sign)
  try {
    const raw = bytes(JSON.stringify([domain, key(s), kind, p.account, data]))
    return base64.encode(raw) + '.' + base64.encode(ed25519.sign(raw, secret))
  } finally {
    secret.fill(0)
  }
}
function verify(p: Profile, s: Space, code: string, kind: string, account?: string) {
  check(code.length <= 120000)
  const [body, sig, ...rest] = code.split('.')
  const raw = base64.decode(body)
  const [d, k, t, a, data] = JSON.parse(utf8.encode(raw))
  const peer = p.peers?.find((x) => x.card.account === a)
  check(
    !rest.length &&
      d === domain &&
      k === key(s) &&
      t === kind &&
      (!account || a === account) &&
      peer &&
      peer.pin === fingerprint(peer.card) &&
      !p.blocked?.includes(a)
  )
  check(ed25519.verify(base64.decode(sig), raw, url.decode(peer.card.signing), { zip215: false }))
  return { account: a as string, data }
}
export async function propose(p: Profile, s: Space, worker: Worker) {
  const { people, revisions } = membership(p, s)
  check(s.owner !== p.account)
  const { pub, priv } = await worker({ op: 'package', me: p.account })
  return update(p, s, {
    ...room(p, s),
    pending: { pub, priv },
    out: sign(p, s, 'package', [revisions[people.indexOf(p.account)], pub]),
  })
}
function offer(p: Profile, s: Space, line: string, people: string[], revisions: string[]) {
  check(line.length <= 2048)
  const {
    account,
    data: [revision, pub],
  } = verify(p, s, line, 'package')
  check(
    people.indexOf(account) > 0 &&
      revision === revisions[people.indexOf(account)] &&
      typeof pub === 'string' &&
      !room(p, s).used?.includes(hash(pub))
  )
  return { account, pub }
}
// Keep partial collections in the encrypted profile, never in a shared clipboard.
export async function receiveCode(p: Profile, s: Space, input: string, worker: Worker, entropy: Entropy) {
  const code = input.trim()
  check(code.length <= 36864)
  const r = room(p, s)
  if (p.account !== s.owner) {
    // Read the type only to route it. enroll still verifies the signature, sender, roster and epoch.
    const type = JSON.parse(utf8.encode(base64.decode(code.split('.')[0])))[2]
    check(type === 'welcome' || type === 'commit')
    return enroll(p, s, code, worker, entropy, type === 'commit')
  }
  const { people, revisions } = membership(p, s)
  const offers: Record<string, string> = {}
  for (const old of Object.values(r.offers ?? {})) {
    try {
      offers[offer(p, s, old, people, revisions).account] = old
    } catch {
      /* stale grant */
    }
  }
  const lines = code.split(/\s+/)
  check(lines.length <= people.length - 1)
  for (const line of lines) {
    const { account } = offer(p, s, line, people, revisions)
    offers[account] = line
  }
  if (Object.keys(offers).length < people.length - 1) return update(p, s, { ...r, offers })
  return enroll(
    p,
    s,
    people
      .slice(1)
      .map((a) => offers[a])
      .join('\n'),
    worker,
    entropy
  )
}
export function sessionMode(p: Profile, s: Space) {
  const r = room(p, s)
  if (!r.live) return r.history ? 'restore' : 'individual'
  const transition = individualMode(p, s, r.live.group)
  if (transition.done) return 'individual'
  if (transition.partial) return 'changing'
  try {
    matches(p, s, r.live)
    return 'mls'
  } catch {
    return 'stale'
  }
}
export function enrollmentStatus(p: Profile, s: Space) {
  const r = room(p, s)
  try {
    const { people, revisions } = membership(p, s)
    const mode = sessionMode(p, s)
    const ready = mode === 'mls'
    const current = mode === 'individual' || mode === 'changing' ? undefined : r.live
    const rotate =
      !!current &&
      current.people.length === people.length + 1 &&
      people.every(
        (a, i) =>
          current.people.includes(a) &&
          (!revisions[i] || current.revisions[current.people.indexOf(a)] === revisions[i])
      )
    const received = Object.values(r.offers ?? {}).flatMap((code) => {
      try {
        return [offer(p, s, code, people, revisions).account]
      } catch {
        return []
      }
    })
    let shareable = false
    if (r.out) {
      if (p.account === s.owner && current) {
        shareable = ready
      } else if (p.account !== s.owner && r.pending) {
        const [d, k, t, a, [revision, pub]] = JSON.parse(utf8.encode(base64.decode(r.out.split('.')[0])))
        shareable =
          d === domain &&
          k === key(s) &&
          t === 'package' &&
          a === p.account &&
          revision === revisions[people.indexOf(a)] &&
          pub === r.pending.pub
      }
    }
    return { received, total: people.length - 1, rotate, shareable, ready, mode }
  } catch {
    return undefined
  }
}
// The owner authenticates each participant's package against the verified card and grant.
// Only a signed Welcome or Commit and public packages leave the issuing device.
export async function enroll(
  p: Profile,
  s: Space,
  input: string,
  worker: Worker,
  entropy: Entropy,
  rotate = false
) {
  const r = room(p, s),
    me = p.account,
    owner = me === s.owner
  const { people, revisions, roster } = membership(p, s)
  check(sessionMode(p, s) !== 'changing')
  let packages: string[], group: string, result, out: string | undefined
  if (rotate) {
    const l = r.live
    check(l && sessionMode(p, s) !== 'individual')
    const removed = l.people.filter((x) => !people.includes(x))
    check(removed.length === 1 && people.length === l.people.length - 1)
    group = l.group
    packages = l.packages.filter((_, i) => l.people[i] !== removed[0])
    const next = l.revisions.filter((_, i) => l.people[i] !== removed[0])
    check(revisions.every((x, i) => !x || x === next[i]))
    revisions.splice(0, revisions.length, ...next)
    let packet
    if (!owner) {
      const v = verify(p, s, input.trim(), 'commit', s.owner).data
      check(v[0] === group && v[1] === l.epoch && v[2] === removed[0])
      check(v[4] === undefined || v[4] === roster)
      packet = v[3]
    }
    result = await worker({ ...l, me, op: owner ? 'remove' : 'advance', removed: removed[0], packet })
    if (owner) out = sign(p, s, 'commit', [group, l.epoch, removed[0], result.packet, roster])
  } else if (owner) {
    const lines = input.trim().split(/\s+/)
    check(lines.length === people.length - 1)
    const byAccount = new Map<string, string>()
    for (const line of lines) {
      const { account, pub } = offer(p, s, line, people, revisions)
      byAccount.set(account, pub)
    }
    const own: Package = await worker({ op: 'package', me })
    packages = [
      own.pub,
      ...people.slice(1).map((a) => {
        const x = byAccount.get(a)
        check(x)
        return x
      }),
    ]
    group = base64.encode(hex.decode(await randomId(entropy)))
    result = await worker({ op: 'create', me, group, people, packages, priv: own.priv })
    out = sign(p, s, 'welcome', [group, people, packages, revisions, result.packet, roster])
  } else {
    const v = verify(p, s, input.trim(), 'welcome', s.owner).data
    group = v[0]
    packages = v[2]
    const index = people.indexOf(me)
    check(
      (v[5] === undefined || v[5] === roster) &&
        same(people, v[1]) &&
        r.pending &&
        packages[index] === r.pending.pub &&
        v[3][index] === revisions[index]
    )
    revisions.splice(0, revisions.length, ...v[3])
    result = await worker({ op: 'join', me, group, people, packages, priv: r.pending.priv, packet: v[4] })
  }
  const live = { roster, state: result.state, epoch: result.epoch, people, packages, group, revisions }
  check(!r.history?.[epoch(live)] && base64.decode(result.historyKey).length === 32)
  return update(p, s, {
    live,
    out,
    used: rotate ? r.used : [...(r.used ?? []), ...packages.map(hash)],
    history: { ...r.history, [epoch(live)]: { key: result.historyKey, messages: {} } },
  })
}
type Post = Extract<GroupEvent, { action: 'post' }>
const ref = (e: Post, from: string) => hash(JSON.stringify([from, e.channel, e.batch, e.body]))
export function remembered(p: Profile, s: SpaceId, e: Post, from: string) {
  for (const h of Object.values(room(p, s).history ?? {})) {
    const msg = h.messages[ref(e, from)]
    if (msg) return msg.text
  }
}
function record(p: Profile, s: Space, state: string, e: Post, from: string, text: string) {
  const r = room(p, s),
    l = r.live!,
    id = epoch(l),
    h = r.history![id]
  return update(p, s, {
    ...r,
    live: { ...l, state },
    history: {
      ...r.history,
      [id]: { ...h, messages: { ...h.messages, [ref(e, from)]: { text, channel: e.channel, from } } },
    },
  })
}
export function checkOutgoing(p: Profile, s: Space, e: Post) {
  const r = room(p, s)
  const mode = sessionMode(p, s)
  check(mode === 'individual' || mode === 'mls')
  if (e.ballot) return
  check((mode === 'mls') === !!e.mls)
  if (!e.mls) return
  check(r.live && r.history?.[epoch(r.live)]?.messages[ref(e, p.account)])
  matches(p, s, r.live)
}
export async function sealPost(
  p: Profile,
  s: Space,
  channel: string,
  text: string,
  batch: string,
  worker: Worker
) {
  const l = room(p, s).live
  check(l && sessionMode(p, s) === 'mls')
  postPlan(p, s, channel, text, batch)
  const result = await worker({
    ...l,
    op: 'seal',
    me: p.account,
    body: JSON.stringify([channel, batch, text]),
  })
  const plan = postPlan(p, s, channel, result.wire, batch, undefined, true)
  check(plan.length === l.people.length - 1)
  return { profile: record(p, s, result.state, plan[0].event as Post, p.account, text), plan }
}
export async function openPost(p: Profile, s: Space, hash: string, worker: Worker) {
  const l = room(p, s).live
  const x = p.letters?.find((x) => x.hash === hash)
  const e = x?.event
  check(
    l && x && x.from !== p.account && e?.kind === 'space' && e.action === 'post' && e.mls && sameSpace(e, s)
  )
  check(channelEntries(p, s, e.channel, directory(p).posts).some((y) => y.hash === hash))
  if (remembered(p, s, e, x.from)) return p
  const result = await worker({ ...l, me: p.account, op: 'open', sender: x.from, wire: e.body })
  const [channel, batch, text] = JSON.parse(result.body)
  check(
    channel === e.channel &&
      batch === e.batch &&
      typeof text === 'string' &&
      !!text &&
      bytes(text).length <= 360
  )
  return record(p, s, result.state, e, x.from, text)
}
// Only authenticated, already opened messages are archived. A restore cannot roll back sending state.
export async function archive(p: Profile, s: Space, entropy: Entropy) {
  const parts = []
  for (const [id, h] of Object.entries(room(p, s).history ?? {})) {
    const iv = hex.decode(await randomId(entropy)).slice(0, 12),
      secret = base64.decode(h.key)
    try {
      const sealed = gcm(secret, iv, bytes(key(s) + id)).encrypt(bytes(JSON.stringify(h.messages)))
      parts.push([
        id,
        await wrapEpoch(
          p,
          key(s) + id,
          JSON.stringify([h.key, base64.encode(iv), base64.encode(sealed)]),
          entropy
        ),
      ])
    } finally {
      secret.fill(0)
    }
  }
  check(parts.length)
  // The outer authenticated list also detects missing or reordered epochs.
  const code = 'XVH2.' + (await wrapEpoch(p, 'index/v2/' + key(s), JSON.stringify(parts), entropy))
  check(code.length <= 4000000)
  return code
}
export function restoreHistory(p: Profile, s: Space, code: string) {
  check(/^XVH[12]\./.test(code) && code.length <= 4000000)
  const parts = JSON.parse(
    code.startsWith('XVH2.')
      ? unwrapEpoch(p, 'index/v2/' + key(s), code.slice(5))
      : utf8.encode(base64.decode(code.slice(5)))
  )
  check(Array.isArray(parts) && parts.length)
  const r = room(p, s),
    history = { ...r.history }
  for (const [id, box] of parts) {
    const [k, v, c] = JSON.parse(unwrapEpoch(p, key(s) + id, box))
    const secret = base64.decode(k)
    try {
      const values = JSON.parse(
        utf8.encode(gcm(secret, base64.decode(v), bytes(key(s) + id)).decrypt(base64.decode(c)))
      )
      const prev = history[id]
      check(!prev || prev.key === k)
      history[id] = { key: k, messages: { ...values, ...prev?.messages } }
    } finally {
      secret.fill(0)
    }
  }
  return update(p, s, { ...r, history })
}
