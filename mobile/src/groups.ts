import { validNFT, validCollection, type Collection } from './nfts.ts'
import { validIcon } from './avatars.ts'
import { fingerprint } from './envelope.ts'
import { sha256 } from '@noble/hashes/sha2.js'
import { hex, utf8 } from '@scure/base'
import { isValidClassicAddress } from 'ripple-address-codec'
import type { Profile, Letter, Pending, Trouble, Peer, Card } from './core.ts'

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
  gate?: Collection
  nft?: string
}
type Member = { card: Card; role: Role }
type Roster = { epoch: string; pages: number; parts: Member[][] }
export type Delivery = { to: string; event: GroupEvent }
type Base = { kind: 'space'; owner: string; id: string; prior: string }
export type Ballot = ['poll', ...string[]] | ['vote', string, number]
export type GroupEvent = Base &
  (
    | { action: 'invite' | 'change' | 'details'; space: Space; role: Role }
    | { action: 'accept' | 'decline' | 'leave' | 'remove' }
    | { action: 'individual'; group: string }
    | { action: 'order'; names: string[]; version: number }
    | { action: 'roster'; epoch: string; page: number; pages: number; members: Member[] }
    | { action: 'post'; channel: string; body: string; batch?: string; ballot?: Ballot; mls?: true }
  )
export type Link = {
  space: Space
  member: string
  role: Role
  status: 'invited' | 'active' | 'closed'
  roster?: Roster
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
  if (s.nft !== undefined) check(validNFT(s.nft) && s.avatar !== undefined)
  if (s.avatar !== undefined) check(validIcon(s.avatar))
  if (s.gate !== undefined) check(validCollection(s.gate))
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
    ...(s.gate
      ? [s.avatar ?? null, s.nft ?? null, s.gate]
      : s.avatar === undefined
        ? []
        : s.nft
          ? [s.avatar, s.nft]
          : [s.avatar]),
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
  if (e.action === 'invite' || e.action === 'change' || e.action === 'details') {
    check(sameSpace(e, e.space) && roles.includes(e.role))
    data.push(e.role, ...metadata(e.space))
  } else if (e.action === 'order') {
    check(
      Array.isArray(e.names) &&
        e.names.length >= 2 &&
        e.names.length <= 6 &&
        new Set(e.names).size === e.names.length
    )
    check(e.names.every((n) => clean(n, 28) && n) && Number.isSafeInteger(e.version) && e.version > 0)
    data.push(e.names, e.version)
  } else if (e.action === 'individual') {
    check(typeof e.group === 'string' && /^[A-Za-z0-9+/]{22}==$/.test(e.group))
    data.push(e.group)
  } else if (e.action === 'post') {
    check(clean(e.channel, 28) && e.channel && clean(e.body, e.mls ? 448 : 360) && e.body)
    data.push(e.channel, e.body)
    if (e.batch !== undefined) {
      check(typeof e.batch === 'string' && /^[a-f0-9]{32}$/.test(e.batch))
      data.push(e.batch)
    }
    if (e.mls !== undefined) {
      check(e.mls === true && e.batch && e.ballot === undefined && /^[A-Za-z0-9+/]+={0,2}$/.test(e.body))
      data.push('mls')
    }
    if (e.ballot !== undefined) {
      const v = e.ballot
      check(Array.isArray(v) && e.batch)
      if (v[0] === 'poll') {
        const options = v.slice(1)
        check(
          options.length >= 2 &&
            options.length <= 5 &&
            options.every((x) => typeof x === 'string' && x && clean(x, 48))
        )
        check(new Set(options.map((x) => String(x).normalize('NFC').toLowerCase())).size === options.length)
      } else
        check(
          v[0] === 'vote' &&
            v.length === 3 &&
            typeof v[1] === 'string' &&
            /^[a-f0-9]{64}$/.test(v[1]) &&
            Number.isInteger(v[2]) &&
            v[2] >= 0 &&
            v[2] < 5 &&
            e.body === '✓'
        )
      data.push(v)
    }
  } else if (e.action === 'roster') {
    check(
      typeof e.epoch === 'string' &&
        /^[A-F0-9]{64}$/.test(e.epoch) &&
        Number.isSafeInteger(e.page) &&
        Number.isSafeInteger(e.pages) &&
        e.page >= 0 &&
        e.page < e.pages &&
        e.pages <= 256 &&
        e.members.length <= 2
    )
    data.push(
      e.epoch,
      e.page,
      e.pages,
      e.members.map(({ card, role }) => {
        check(roles.includes(role) && fingerprint(card) && card.account !== e.owner)
        return [card.account, card.signing, card.encryption, role]
      })
    )
  } else check(['accept', 'decline', 'leave', 'remove'].includes(e.action))
  const raw = JSON.stringify(data)
  check(utf8.decode(raw).length <= 640)
  return raw
}
export function parseSpace(values: any[]): GroupEvent {
  const [, owner, id, prior, action, a, b, name, description, channels, avatar, nft, gate] = values
  const base = { kind: 'space' as const, owner, id, prior, action }
  if (action === 'invite' || action === 'change' || action === 'details')
    return {
      ...base,
      role: a,
      space: {
        owner,
        id,
        kind: b,
        name,
        description,
        ...(avatar == null ? {} : { avatar }),
        ...(nft == null ? {} : { nft }),
        ...(gate === undefined ? {} : { gate }),
        channels: channels.map(([name, mode]: string[]) => ({ name, mode })),
      },
    }
  if (action === 'order') return { ...base, names: a, version: b }
  if (action === 'individual') return { ...base, group: a }
  if (action === 'post')
    return {
      ...base,
      channel: a,
      body: b,
      ...(name === undefined ? {} : { batch: name }),
      ...(description === undefined ? {} : description === 'mls' ? { mls: true } : { ballot: description }),
    }
  if (action === 'roster')
    return {
      ...base,
      epoch: a,
      page: b,
      pages: name,
      members: description.map(([account, signing, encryption, role]: string[]) => ({
        card: { account, signing, encryption },
        role,
      })),
    }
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
export function setSpaceIcon(p: Profile, s: Space, avatar: number, nft?: string) {
  const { nft: old, ...rest } = s
  return replaceSpace(p, s, { ...rest, avatar, ...(nft ? { nft } : {}) })
}
function replaceSpace(p: Profile, s: Space, next: Space) {
  const current = directory(p).spaces.find((x) => sameSpace(x, s))
  check(current && JSON.stringify(current) === JSON.stringify(s))
  return addSpace({ ...p, spaces: (p.spaces ?? []).filter((x) => !sameSpace(x, s)) }, next)
}
export function hasChanges(s: Space, link: Link) {
  return (
    s.channels.length !== link.space.channels.length ||
    s.avatar !== link.space.avatar ||
    s.nft !== link.space.nft
  )
}
// A metadata update never rotates the membership revision or changes the recipient's role.
export function detailsPlan(p: Profile, s: Space): Delivery[] {
  check(s.owner === p.account)
  return directory(p)
    .memberships.filter(
      (l) =>
        sameSpace(s, l.space) &&
        l.status === 'active' &&
        hasChanges(s, l) &&
        !p.blocked?.includes(l.member) &&
        p.peers?.some((x) => x.card.account === l.member)
    )
    .map((l) => ({
      to: l.member,
      event: {
        kind: 'space',
        owner: s.owner,
        id: s.id,
        action: 'details',
        role: l.role,
        prior: l.revision,
        space: s,
      },
    }))
}
export function listed(link: Link) {
  const r = link.roster
  return r && r.parts.length === r.pages ? r.parts.flat() : []
}
export function rosterPlan(p: Profile, space: Space, exclude?: string): Delivery[] {
  check(space.owner === p.account)
  const links = directory(p)
    .memberships.filter((l) => sameSpace(l.space, space) && l.status === 'active' && l.member !== exclude)
    .sort((a, b) => (a.member < b.member ? -1 : 1))
  const all = links.map((l) => {
    const peer = p.peers?.find((x) => x.card.account === l.member)
    check(
      peer &&
        !p.blocked?.includes(l.member) &&
        peer.pin === fingerprint(peer.card) &&
        l.space.channels.length === space.channels.length
    )
    return { card: peer.card, role: l.role }
  })
  if (links.length === 1 && !links[0].roster) return []
  const epoch = hex
    .encode(sha256(utf8.decode(JSON.stringify([space.owner, space.id, links.map((l) => l.revision), all]))))
    .toUpperCase()
  const plan: Delivery[] = []
  for (const l of links) {
    const others = all.filter((m) => m.card.account !== l.member)
    const pages = Math.max(1, Math.ceil(others.length / 2))
    for (let page = 0; page < pages; page++) {
      if (l.roster?.epoch === epoch && l.roster.parts[page]) continue
      const event: GroupEvent = {
        kind: 'space',
        owner: space.owner,
        id: space.id,
        prior: l.revision,
        action: 'roster',
        page,
        pages,
        epoch,
        members: others.slice(page * 2, page * 2 + 2),
      }
      spacePayload(event)
      plan.push({ to: l.member, event })
    }
  }
  return plan
}
export function channelRoutes(p: Profile, space: Space, channel: string, links: Link[]) {
  const owner = space.owner === p.account
  const routes: { to: string; link: Link }[] = []
  for (const link of links) {
    const to = owner ? link.member : space.owner
    if (
      !sameSpace(link.space, space) ||
      link.status !== 'active' ||
      (!owner && link.member !== p.account) ||
      p.blocked?.includes(to) ||
      !p.peers?.some((x) => x.card.account === to) ||
      !link.space.channels.some((c) => c.name === channel)
    )
      continue
    if (!owner && link.roster && link.roster.parts.length !== link.roster.pages) return []
    routes.push({ to, link })
    if (!owner)
      for (const { card } of listed(link)) {
        if (p.blocked?.includes(card.account)) continue
        routes.push({ to: card.account, link: { ...link, revision: link.roster!.epoch } })
      }
  }
  return routes
}
// A published card is only valid in its own channel. It never pairs a direct contact.
export function groupPeer(p: Profile, account: string, event?: GroupEvent): Peer | undefined {
  const verified = p.peers?.find((x) => x.card.account === account)
  if (p.blocked?.includes(account)) return
  if (!event && verified) return verified
  if (
    event &&
    ((event.action !== 'post' && event.action !== 'order') ||
      account === event.owner ||
      event.owner === p.account)
  )
    return verified
  for (const l of directory(p).memberships) {
    if (
      l.member !== p.account ||
      l.status !== 'active' ||
      p.blocked?.includes(l.space.owner) ||
      (event && (!sameSpace(l.space, event) || l.roster?.epoch !== event.prior))
    )
      continue
    const m = listed(l).find((m) => m.card.account === account)
    if (m) {
      const pin = fingerprint(m.card)
      if (verified && verified.pin !== pin) return
      return { card: m.card, pin }
    }
  }
}
export function postPlan(
  p: Profile,
  s: Space,
  channel: string,
  body: string,
  batch: string,
  ballot?: Ballot,
  mls = false
) {
  const { memberships } = directory(p)
  const routes = channelRoutes(p, s, channel, memberships)
  check(routes.length > 0)
  if (p.account === s.owner) check(!rosterPlan(p, s).length)
  return routes.map(({ to, link }) => {
    const event = publication(link, channel, body, batch, ballot, mls)
    authorize(p, to, event)
    return { to, event }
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
  // Every payment has its own envelope. Render one logical publication per author.
  const logical = new Map<string, (typeof entries)[number]>()
  for (const item of entries) {
    const e = item.event
    const id =
      e?.kind === 'space' && e.action === 'post' && e.batch
        ? ('from' in item ? item.from : p.account) + '.' + e.batch
        : item.hash
    logical.set(id, item)
  }
  return [...logical.values()]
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
export function publication(
  link: Link,
  channel: string,
  body: string,
  batch?: string,
  ballot?: Ballot,
  mls = false
): GroupEvent {
  return {
    kind: 'space',
    action: 'post',
    owner: link.space.owner,
    id: link.space.id,
    prior: link.revision,
    channel,
    body,
    ...(batch ? { batch } : {}),
    ...(ballot ? { ballot } : {}),
    ...(mls ? { mls: true as const } : {}),
  }
}
const key = (e: GroupEvent, member: string) => [e.owner, e.id, member].join('.')
type Switch = { members: Set<string>; complete: boolean }
const switchKey = (s: Pick<Space, 'id' | 'owner'>, group: string) => s.owner + '.' + s.id + '.' + group
type Order = Extract<GroupEvent, { action: 'order' }>
const orderKey = (s: Pick<Space, 'owner' | 'id'>) => s.owner + '.' + s.id
function arranged(s: Space, names: string[]) {
  const list = names.map((n) => s.channels.find((c) => c.name === n))
  check(list.length === s.channels.length && new Set(list).size === list.length && list.every(Boolean))
  return { ...s, channels: list as Channel[] }
}
export function localOrder(p: Profile, s: Space, names: string[]) {
  check(
    s.owner === p.account &&
      !directory(p).memberships.some((l) => sameSpace(l.space, s) && l.status !== 'closed')
  )
  return replaceSpace(p, s, arranged(s, names))
}
// A single order for the whole batch. Concurrent edits use the same tie-break
// on every device, independent of which recipient was paid first.
function rank(e: Order) {
  return JSON.stringify(e.names)
}
function applyOrder(state: State, e: Order, s: Space, ledger: number) {
  check(e.version <= ledger)
  arranged(s, e.names)
  const old = state.orders.get(orderKey(s))
  if (!old || e.version > old.version || (e.version === old.version && rank(e) > rank(old)))
    state.orders.set(orderKey(s), e)
}
export function orderPlan(p: Profile, s: Space, names: string[], version?: number): Delivery[] {
  const { memberships, spaces } = directory(p)
  const current = spaces.find((x) => sameSpace(x, s))
  check(current && JSON.stringify(current.channels) === JSON.stringify(s.channels))
  arranged(s, names)
  const links = memberships.filter((l) => sameSpace(l.space, s) && l.status === 'active')
  const own = s.owner === p.account
  check(own || links[0]?.role === 'admin')
  if (own) check(!rosterPlan(p, s).length && links.every((l) => l.space.channels.length === names.length))
  const routes = channelRoutes(p, s, names[0], links)
  check(routes.length > 0 && routes.length === (own ? links.length : 1 + listed(links[0]).length))
  const last = (p.letters ?? []).reduce((n, l) => Math.max(n, l.ledger), 0)
  const v = version ?? last + 1
  const old = replay(p).orders.get(orderKey(s))
  if (old) check(v > old.version || (v === old.version && JSON.stringify(names) === rank(old)))
  return routes.flatMap(({ to, link }) => {
    const event: Order = {
      kind: 'space',
      action: 'order',
      owner: s.owner,
      id: s.id,
      prior: link.revision,
      names,
      version: v,
    }
    authorize(p, to, event)
    if (
      p.letters?.some(
        (l) =>
          l.from === p.account &&
          l.to === to &&
          l.event?.kind === 'space' &&
          l.event.action === 'order' &&
          spacePayload(l.event) === spacePayload(event)
      )
    )
      return []
    return [{ to, event }]
  })
}
type State = {
  orders: Map<string, Order>
  changes: Map<string, Switch>
  account: string
  distributed: Map<string, Space>
  links: Map<string, Link>
  posts: Post[]
}
// Each invitation concerns one verified route. Only the owner changes access.
// An authenticated revocation also wins over an acceptance in the same ledger.
function advance(
  state: State,
  e: GroupEvent,
  from: string,
  to: string,
  hash: string,
  ledger = Number.MAX_SAFE_INTEGER
) {
  const owner = from === e.owner
  check(from !== to)
  if (!owner && to !== e.owner) {
    check(e.action === 'order' || (e.action === 'post' && !!e.batch))
    const self = state.links.get(key(e, state.account))
    check(self?.status === 'active' && self.roster?.epoch === e.prior)
    const other = listed(self).find((m) => m.card.account === (from === state.account ? to : from))
    if (e.action === 'order') {
      check(other && (from === state.account ? self.role : other.role) === 'admin')
      return applyOrder(state, e, self.space, ledger)
    }
    const channel = self.space.channels.find((ch) => ch.name === e.channel)
    check(other && channel && canPost(from === state.account ? self.role : other.role, channel.mode))
    state.posts.push({
      owner: e.owner,
      id: e.id,
      hash,
      author: from,
      member: state.account,
      channel: e.channel,
      body: e.mls ? '🔒 MLS' : e.ballot?.[0] === 'vote' ? '✓' : e.body,
    })
    return
  }
  const member = owner ? to : from
  const k = key(e, member),
    prev = state.links.get(k)
  if (e.action === 'remove') {
    check(owner && prev && prev.status !== 'closed' && e.prior === prev.grant)
    state.links.set(k, { ...prev, status: 'closed', revision: hash })
    return
  }
  check((prev?.revision ?? '') === e.prior)
  if (e.action === 'invite' || e.action === 'change' || e.action === 'details') {
    check(owner && (e.action === 'invite' ? !prev || prev.status === 'closed' : prev?.status === 'active'))
    if (prev) {
      const a = prev.space,
        b = e.space
      check(
        a.kind === b.kind &&
          a.name === b.name &&
          a.description === b.description &&
          JSON.stringify(a.gate) === JSON.stringify(b.gate) &&
          a.channels.every((c) => b.channels.some((next) => next.name === c.name && next.mode === c.mode))
      )
    }
    if (e.action === 'invite' && prev && state.account === member) state.orders.delete(orderKey(e))
    if (e.action === 'details') {
      check(prev && prev.status === 'active' && prev.role === e.role)
      state.distributed.set(e.owner + '.' + e.id, e.space)
      state.links.set(k, { ...prev, space: e.space })
      return
    }
    state.distributed.set(e.owner + '.' + e.id, e.space)
    state.links.set(k, {
      space: e.space,
      member,
      role: e.role,
      status: e.action === 'invite' ? 'invited' : 'active',
      ...(e.action === 'change' && prev?.roster ? { roster: { epoch: '', pages: 1, parts: [] } } : {}),
      grant: hash,
      revision: hash,
    })
    return
  }
  check(prev)
  if (e.action === 'order') {
    check(prev.status === 'active' && (owner || prev.role === 'admin'))
    return applyOrder(state, e, prev.space, ledger)
  }
  if (e.action === 'individual') {
    check(owner && prev.status === 'active')
    const id = switchKey(e, e.group)
    const change = state.changes.get(id) ?? { members: new Set<string>(), complete: false }
    change.members.add(member)
    change.complete ||= [...state.links.values()].every(
      (l) => !sameSpace(l.space, e) || l.status !== 'active' || change.members.has(l.member)
    )
    state.changes.set(id, change)
    return
  }
  if (e.action === 'roster') {
    check(owner && prev.status === 'active')
    // A later page can arrive first when history is fetched newest-first.
    // Invalidate the older roster immediately. Replay fills the gap in ledger order.
    if (e.page > 0 && prev.roster?.epoch !== e.epoch) {
      state.links.set(k, { ...prev, roster: { epoch: e.epoch, pages: e.pages, parts: [] } })
      return
    }
    const parts = e.page === 0 ? [] : prev.roster?.parts
    check(
      parts &&
        parts.length === e.page &&
        (e.page === 0 || (prev.roster?.epoch === e.epoch && prev.roster.pages === e.pages))
    )
    const all = [...parts.flat(), ...e.members]
    check(
      !all.some((m) => m.card.account === member) &&
        new Set(all.map((m) => m.card.account)).size === all.length
    )
    state.links.set(k, { ...prev, roster: { epoch: e.epoch, pages: e.pages, parts: [...parts, e.members] } })
    return
  }
  if (e.action === 'post') {
    const channel = prev.space.channels.find((c) => c.name === e.channel)
    check(prev.status === 'active' && channel && canPost(owner ? 'owner' : prev.role, channel.mode))
    state.posts.push({
      owner: e.owner,
      id: e.id,
      author: from,
      member,
      channel: channel.name,
      body: e.mls ? '🔒 MLS' : e.ballot?.[0] === 'vote' ? '✓' : e.body,
      hash,
    })
    return
  }
  check(!owner && (e.action === 'leave' ? prev.status === 'active' : prev.status === 'invited'))
  state.links.set(k, { ...prev, status: e.action === 'accept' ? 'active' : 'closed', revision: hash })
}
function replay(p: Profile): State {
  const state: State = {
    orders: new Map(),
    changes: new Map(),
    account: p.account,
    distributed: new Map(),
    links: new Map(),
    posts: [],
  }
  const seen = new Set<string>()
  // transport.merge orders validated letters by ledger and transaction index.
  for (const x of p.letters ?? []) {
    if (x.event?.kind !== 'space' || (x.from !== p.account && x.to !== p.account) || seen.has(x.hash))
      continue
    seen.add(x.hash)
    try {
      advance(state, x.event, x.from, x.to, x.hash, x.ledger)
      if ((x.event.action === 'remove' || x.event.action === 'leave') && x.event.owner === p.account) {
        const event = x.event
        if (![...state.links.values()].some((l) => sameSpace(l.space, event) && l.status === 'active'))
          state.orders.delete(orderKey(event))
      }
    } catch {
      /* Missing predecessor or unauthorized event. Re-evaluate after backfill. */
    }
  }
  return state
}
// Scope the owner's validated decision to one MLS group ID. A fresh admission
// creates a different ID, so backfilling an old decision cannot retire a new session.
export function individualMode(p: Profile, s: Space, group: string) {
  const state = replay(p),
    change = state.changes.get(switchKey(s, group))
  const targets = [...state.links.values()].filter(
    (l) => sameSpace(l.space, s) && l.status === 'active' && !change?.members.has(l.member)
  )
  const done = !!change && (change.complete || !targets.length)
  const plan: Delivery[] =
    done || s.owner !== p.account
      ? []
      : targets.map((l) => ({
          to: l.member,
          event: { kind: 'space', id: s.id, owner: s.owner, action: 'individual', group, prior: l.revision },
        }))
  return { done, partial: !!change && !done, plan }
}
export function directory(p: Profile) {
  const { links, posts, distributed, orders } = replay(p)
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
  return {
    spaces: spaces.map((s) => {
      const order = orders.get(orderKey(s))
      if (!order) return s
      const extra = s.channels.filter((c) => !order.names.includes(c.name))
      const sorted = order.names.flatMap((n) => s.channels.filter((c) => c.name === n))
      return { ...s, channels: [...sorted, ...extra] }
    }),
    memberships,
    posts,
  }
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
  check(!p.blocked?.includes(to) && groupPeer(p, to, e))
  if (e.action === 'invite' || e.action === 'change' || e.action === 'details') {
    const own = directory(p).spaces.find((s) => sameSpace(s, e))
    check(own && JSON.stringify(metadata(own)) === JSON.stringify(metadata(e.space)))
  }
  if (e.action === 'individual') {
    const space = directory(p).spaces.find((s) => sameSpace(e, s))
    check(
      space &&
        p.rooms?.[e.owner + '.' + e.id]?.live?.group === e.group &&
        individualMode(p, space, e.group).plan.some((d) => d.to === to)
    )
  }
  advance(replay(p), e, p.account, to, '')
}
