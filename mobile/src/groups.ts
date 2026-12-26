import { avatars } from './avatars.ts'
import { utf8 } from '@scure/base'
import { isValidClassicAddress } from 'ripple-address-codec'
import type { Profile, Letter, Pending, Trouble } from './core.ts'

export const roles = ['admin', 'member', 'reader'] as const
export type Role = (typeof roles)[number]
export type Channel = { name: string; mode: 'talk' | 'news' }
export type Space = {
  id: string
  owner: string
  kind: 'group' | 'community'
  name: string
  description: string
  channels: Channel[]
  avatar?: number
}
type Base = { kind: 'space'; owner: string; id: string; prior: string }
export type GroupEvent = Base &
  (
    | { action: 'invite' | 'change'; space: Space; role: Role }
    | { action: 'accept' | 'decline' | 'leave' | 'remove' }
    | { action: 'post'; channel: string; body: string }
  )
export type Link = {
  space: Space
  member: string
  role: Role
  status: 'invited' | 'active' | 'closed'
  grant: string
  revision: string
}
export type Post = {
  owner: string
  id: string
  hash: string
  author: string
  member: string
  channel: string
  body: string
}
export function canPost(role: Role | 'owner', mode: Channel['mode']) {
  return role === 'owner' || role === 'admin' || (role === 'member' && mode === 'talk')
}
const clean = (s: string, max: number) =>
  typeof s === 'string' &&
  s === s.trim() &&
  utf8.decode(s).length <= max &&
  !/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(s) &&
  utf8.encode(utf8.decode(s)) === s
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid group operation')
}
export const sameSpace = (a: Pick<Space, 'owner' | 'id'>, b: Pick<Space, 'owner' | 'id'>) =>
  a.id === b.id && a.owner === b.owner
function metadata(s: Space) {
  check(s.kind === 'group' || s.kind === 'community')
  check(clean(s.name, 48) && s.name && clean(s.description, 96))
  check(Array.isArray(s.channels) && s.channels.length >= 1 && s.channels.length <= 6)
  if (s.avatar !== undefined) check(Number.isInteger(s.avatar) && s.avatar >= 0 && s.avatar < avatars.length)
  const names = new Set<string>()
  return [
    s.kind,
    s.name,
    s.description,
    s.channels.map(({ name, mode }) => {
      check(clean(name, 28) && name && !names.has(name.toLowerCase()) && (mode === 'talk' || mode === 'news'))
      names.add(name.toLowerCase())
      return [name, mode]
    }),
    // Omit the optional suffix for byte-identical original XV04 grants.
    ...(s.avatar === undefined ? [] : [s.avatar]),
  ]
}
// Only explicit fields are carried by the existing signed, two-party XV04 envelope.
export function spacePayload(e: GroupEvent) {
  check(
    e.kind === 'space' &&
      typeof e.id === 'string' &&
      /^[a-f0-9]{32}$/.test(e.id) &&
      typeof e.owner === 'string' &&
      isValidClassicAddress(e.owner)
  )
  check(
    typeof e.prior === 'string' && ((e.action === 'invite' && !e.prior) || /^[A-F0-9]{64}$/.test(e.prior))
  )
  const data: unknown[] = ['space', e.owner, e.id, e.prior, e.action]
  if (e.action === 'invite' || e.action === 'change') {
    check(sameSpace(e, e.space) && roles.includes(e.role))
    data.push(e.role, ...metadata(e.space))
  } else if (e.action === 'post') {
    check(clean(e.channel, 28) && e.channel && clean(e.body, 360) && e.body)
    data.push(e.channel, e.body)
  } else check(['accept', 'decline', 'leave', 'remove'].includes(e.action))
  const raw = JSON.stringify(data)
  check(utf8.decode(raw).length <= 640)
  return raw
}
export function parseSpace(values: any[]): GroupEvent {
  const [, owner, id, prior, action, a, b, name, description, channels, avatar] = values
  const base = { kind: 'space' as const, owner, id, prior, action }
  if (action === 'invite' || action === 'change')
    return {
      ...base,
      role: a,
      space: {
        owner,
        id,
        kind: b,
        name,
        description,
        ...(avatar === undefined ? {} : { avatar }),
        channels: channels.map(([name, mode]: string[]) => ({ name, mode })),
      },
    }
  if (action === 'post') return { ...base, channel: a, body: b }
  return base
}
export function addSpace(p: Profile, s: Space): Profile {
  check(p.keys && s.owner === p.account && !p.spaces?.some((x) => sameSpace(x, s)))
  // Leave room for a full revision reference on every grant.
  spacePayload({
    kind: 'space',
    id: s.id,
    owner: s.owner,
    space: s,
    role: 'member',
    action: 'change',
    prior: 'A'.repeat(64),
  })
  return { ...p, spaces: [s, ...(p.spaces ?? [])] }
}
export function addChannel(p: Profile, s: Space, c: Channel): Profile {
  return replaceSpace(p, s, { ...s, channels: [...s.channels, c] })
}
export function setSpaceIcon(p: Profile, s: Space, avatar: number) {
  return replaceSpace(p, s, { ...s, avatar })
}
function replaceSpace(p: Profile, s: Space, next: Space) {
  const current = directory(p).spaces.find((x) => sameSpace(x, s))
  check(current && JSON.stringify(current) === JSON.stringify(s))
  return addSpace({ ...p, spaces: (p.spaces ?? []).filter((x) => !sameSpace(x, s)) }, next)
}
export function hasChanges(s: Space, link: Link) {
  return s.channels.length !== link.space.channels.length || s.avatar !== link.space.avatar
}
// The owner sees the channel as one conversation. Delivery still uses one verified route per send.
export function channelRoutes(p: Profile, space: Space, channel: string, links: Link[]) {
  const owner = space.owner === p.account
  return links.flatMap((link) => {
    const to = owner ? link.member : space.owner
    if (
      !sameSpace(link.space, space) ||
      link.status !== 'active' ||
      (!owner && link.member !== p.account) ||
      p.blocked?.includes(to) ||
      !p.peers?.some((peer) => peer.card.account === to) ||
      !link.space.channels.some((ch) => ch.name === channel)
    )
      return []
    return [{ to, link }]
  })
}
// Only show posts accepted by the ordered permission replay, plus our own outbox.
export function channelEntries(p: Profile, space: Space, channel: string, posts: Post[]) {
  const hashes = new Set(posts.filter((x) => sameSpace(x, space) && x.channel === channel).map((x) => x.hash))
  const entries: (Letter | Pending | Trouble)[] = (p.letters ?? []).filter((x) => hashes.has(x.hash))
  for (const entry of [p.trouble, p.pending]) {
    const e = entry?.event
    if (
      entry &&
      e?.kind === 'space' &&
      e.action === 'post' &&
      sameSpace(e, space) &&
      e.channel === channel &&
      !hashes.has(entry.hash)
    ) {
      hashes.add(entry.hash)
      entries.push(entry)
    }
  }
  return entries
}
export function grant(s: Space, role: Role, link?: Link): GroupEvent {
  return {
    kind: 'space',
    id: s.id,
    owner: s.owner,
    action: link?.status === 'active' ? 'change' : 'invite',
    prior: link?.revision ?? '',
    role,
    space: s,
  }
}
export function respond(link: Link, action: 'decline' | 'leave' | 'remove' | 'accept'): GroupEvent {
  return {
    kind: 'space',
    owner: link.space.owner,
    id: link.space.id,
    prior: action === 'remove' ? link.grant : link.revision,
    action,
  }
}
export function publication(link: Link, channel: string, body: string): GroupEvent {
  return {
    kind: 'space',
    action: 'post',
    owner: link.space.owner,
    id: link.space.id,
    prior: link.revision,
    channel,
    body,
  }
}
const key = (e: GroupEvent, member: string) => [e.owner, e.id, member].join('.')
type State = { distributed: Map<string, Space>; links: Map<string, Link>; posts: Post[] }
// Each invitation concerns one verified route. Only the owner changes access.
// An authenticated revocation also wins over an acceptance in the same ledger.
function advance(state: State, e: GroupEvent, from: string, to: string, hash: string) {
  const owner = from === e.owner
  check(from !== to && (owner || to === e.owner))
  const member = owner ? to : from
  const k = key(e, member),
    prev = state.links.get(k)
  if (e.action === 'remove') {
    check(owner && prev && prev.status !== 'closed' && e.prior === prev.grant)
    state.links.set(k, { ...prev, status: 'closed', revision: hash })
    return
  }
  check((prev?.revision ?? '') === e.prior)
  if (e.action === 'invite' || e.action === 'change') {
    check(owner && (e.action === 'invite' ? !prev || prev.status === 'closed' : prev?.status === 'active'))
    if (prev) {
      const a = prev.space,
        b = e.space
      check(
        a.kind === b.kind &&
          a.name === b.name &&
          a.description === b.description &&
          a.channels.every((c, i) => b.channels[i]?.name === c.name && b.channels[i].mode === c.mode)
      )
    }
    state.distributed.set(e.owner + '.' + e.id, e.space)
    state.links.set(k, {
      space: e.space,
      member,
      role: e.role,
      status: e.action === 'invite' ? 'invited' : 'active',
      grant: hash,
      revision: hash,
    })
    return
  }
  check(prev)
  if (e.action === 'post') {
    const channel = prev.space.channels.find((c) => c.name === e.channel)
    check(prev.status === 'active' && channel && canPost(owner ? 'owner' : prev.role, channel.mode))
    state.posts.push({
      owner: e.owner,
      id: e.id,
      author: from,
      member,
      channel: channel.name,
      body: e.body,
      hash,
    })
    return
  }
  check(!owner && (e.action === 'leave' ? prev.status === 'active' : prev.status === 'invited'))
  state.links.set(k, { ...prev, status: e.action === 'accept' ? 'active' : 'closed', revision: hash })
}
function replay(p: Profile): State {
  const state: State = { distributed: new Map(), links: new Map(), posts: [] }
  const seen = new Set<string>()
  // transport.merge orders validated letters by ledger and transaction index.
  for (const x of p.letters ?? []) {
    if (x.event?.kind !== 'space' || (x.from !== p.account && x.to !== p.account) || seen.has(x.hash))
      continue
    seen.add(x.hash)
    try {
      advance(state, x.event, x.from, x.to, x.hash)
    } catch {
      /* Missing predecessor or unauthorized event. Re-evaluate after backfill. */
    }
  }
  return state
}
export function directory(p: Profile) {
  const { links, posts, distributed } = replay(p)
  const memberships = [...links.values()]
  const spaces = [...(p.spaces ?? [])]
  // Rebuild from the last validated grant, even if another member was invited first.
  // A local icon change may still be waiting for the owner to share it.
  for (const s of distributed.values()) {
    if (s.owner !== p.account) continue
    const index = spaces.findIndex((x) => sameSpace(x, s))
    if (index < 0) spaces.push(s)
    else if (spaces[index].channels.length < s.channels.length) spaces[index] = s
  }
  for (const link of memberships) {
    if (link.member === p.account && link.status !== 'closed' && !p.blocked?.includes(link.space.owner))
      spaces.push(link.space)
  }
  return { spaces, memberships, posts }
}
// Invitations remain actionable until a validated response or cancellation.
export function incomingInvitations(p: Profile) {
  const known = new Set(p.peers?.map((peer) => peer.card.account))
  return [...replay(p).links.values()]
    .filter(
      ({ status, member, space }) =>
        status === 'invited' &&
        member === p.account &&
        known.has(space.owner) &&
        !p.blocked?.includes(space.owner)
    )
    .map((link) => link.grant)
}
export function authorize(p: Profile, to: string, e: GroupEvent) {
  spacePayload(e)
  check(!p.blocked?.includes(to) && p.peers?.some((peer) => peer.card.account === to))
  if (e.action === 'invite' || e.action === 'change') {
    const own = directory(p).spaces.find((s) => sameSpace(s, e))
    check(own && JSON.stringify(metadata(own)) === JSON.stringify(metadata(e.space)))
  }
  advance(replay(p), e, p.account, to, '')
}
