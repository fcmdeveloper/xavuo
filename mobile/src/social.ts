import { validNFT } from './nfts.ts'
import type { PublicIdentity } from './publicProfile.ts'
import { markRead } from './unread.ts'
import { parseSpace, spacePayload } from './groups.ts'
import { hex, utf8 } from '@scure/base'
import type { Invitation, Letter, Peer, Persona, Profile, SocialEvent } from './core.ts'
import { isValidClassicAddress } from 'ripple-address-codec'
import { open, pair, parseCode } from './envelope.ts'

import { avatars, validIcon } from './avatars.ts'
export { avatars }
const clean = (x: unknown, max: number) =>
  typeof x === 'string' &&
  x.length <= max &&
  x === x.trim() &&
  !/[\x00-\x1f\x7f-\x9f\u061c\u200b\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/u.test(x) &&
  utf8.encode(utf8.decode(x)) === x
export function validPersona(v: Persona) {
  return (
    clean(v.name, 32) &&
    !!v.name &&
    clean(v.bio, 100) &&
    validIcon(v.avatar) &&
    (v.nft === undefined || validNFT(v.nft))
  )
}
import { invoicePayload } from './invoices.ts'
import { encodeFragment, parseFragment, collapseFragments } from './fragment.ts'
// Multipart frames use a compact header. Other social events keep their fixed padding.
export function encodeEvent(event: SocialEvent) {
  if (event.kind === 'fragment') return encodeFragment(event)
  let raw: string
  if (event.kind === 'invoice') raw = invoicePayload(event)
  else if (event.kind === 'space') raw = spacePayload(event)
  else if (event.kind === 'read' && typeof event.message === 'string' && /^[0-9A-F]{64}$/.test(event.message))
    raw = JSON.stringify(['read', event.message])
  else if (event.kind === 'request') raw = JSON.stringify(['request'])
  else if (
    event.kind === 'edit' &&
    typeof event.previous === 'string' &&
    /^[0-9A-F]{64}$/.test(event.previous) &&
    typeof event.text === 'string' &&
    event.text.trim() &&
    utf8.encode(utf8.decode(event.text)) === event.text
  ) {
    raw = JSON.stringify(['edit', event.previous, event.text])
  } else if (event.kind === 'profile' && validPersona(event.value)) {
    const { name, bio, avatar } = event.value
    raw = JSON.stringify(['profile', name, bio, avatar, ...(event.value.nft ? [event.value.nft] : [])])
  } else throw Error('Event')
  return raw + ' '.repeat(640 - utf8.decode(raw).length)
}
export function readLetter(p: Profile, peer: Peer, from: string, to: string, frame: Uint8Array) {
  const { id, text, structured } = open(p, peer, from, to, frame)
  if (!structured) return { id, text }
  if (text.startsWith('~F1')) return { id, text: '', event: parseFragment(text) }
  const values = JSON.parse(text)
  const [kind, name, bio, avatar, nft] = values
  const event: SocialEvent =
    kind === 'invoice'
      ? { kind, unit: name, value: bio, ttl: avatar, note: nft }
      : kind === 'space'
        ? parseSpace(values)
        : kind === 'request'
          ? { kind }
          : kind === 'read'
            ? { kind, message: name }
            : kind === 'edit'
              ? { kind, previous: name, text: bio }
              : { kind, value: { name, bio, avatar, ...(nft === undefined ? {} : { nft }) } }
  if (event.kind === 'invoice' && (p.mainnet || peer.card.mainnet)) throw Error('Testnet only')
  if (encodeEvent(event) !== text) throw Error('Event encoding')
  return { id, text: '', event }
}

// A wallet address by itself never authenticates a messaging identity.
export function inspectContact(p: Profile, value: string, expected?: string) {
  const raw = value.trim()
  if (isValidClassicAddress(raw)) return { kind: 'walletQr' } as const
  if (raw.startsWith(p.mainnet ? 'xavuo-tn-v2.' : 'xavuo-mn-v2.')) return { kind: 'wrongRealm' } as const
  const peer = parseCode(raw, !!p.mainnet)
  const address = peer.card.account
  if (address === p.account) return { kind: 'ownQr' } as const
  if (expected && expected !== address) return { kind: 'otherQr' } as const
  const existing = conversations(p).find((x) => x.address === address)
  if (existing) {
    if (
      existing.peer.pin !== peer.pin ||
      existing.peer.card.encryption !== peer.card.encryption ||
      existing.peer.card.signing !== peer.card.signing
    )
      return { kind: 'changedQr', existing } as const
    return { kind: 'existingQr', existing } as const
  }
  if (p.blocked?.includes(address)) return { kind: 'contactBlocked' } as const
  link(p, peer, expected)
  return { kind: 'newQr', peer } as const
}

export function setHidden(p: Profile, address: string, hidden: boolean): Profile {
  if (!p.peers?.some((x) => x.card.account === address) || (hidden && p.pending?.to === address))
    throw Error('Contact')
  const next = new Set(p.hiddenPeers)
  if (hidden) next.add(address)
  else next.delete(address)
  if (!hidden) return { ...p, hiddenPeers: [...next] }
  const from = new Set(p.letters?.filter((x) => x.from === address).map((x) => x.hash))
  return {
    ...markRead(p, address),
    hiddenPeers: [...next],
    readCandidates: p.readCandidates?.filter((h) => !from.has(h)),
  }
}

export function link(p: Profile, peer: Peer, expected?: string): Profile {
  const account = peer.card.account
  if ((expected && account !== expected) || p.blocked?.includes(account)) throw Error('Address')
  const next = pair(p, peer)
  const request = p.requests?.find((x) => x.from === account)
  if (!request) {
    if (expected) throw Error('Missing request')
    return next
  }
  // Authenticate the quarantined frame with the independently scanned card.
  const { frame, ...origin } = request
  const content = readLetter(p, peer, account, p.account, hex.decode(frame))
  return {
    ...next,
    requests: p.requests!.filter((x) => x !== request),
    letters: [...(p.letters ?? []), { ...origin, ...content, to: p.account }].sort(order),
  }
}
export function order(a: Letter, b: Letter) {
  return (
    a.ledger - b.ledger ||
    (a.index ?? 0) - (b.index ?? 0) ||
    a.sequence - b.sequence ||
    a.hash.localeCompare(b.hash)
  )
}
export function dismiss(p: Profile, request: Invitation, block = false): Profile {
  const { from, sequence } = request
  if (!p.requests?.some((x) => x.hash === request.hash)) throw Error('Stale request')
  return {
    ...p,
    requests: p.requests.filter((x) => x.from !== from),
    ignored: { ...p.ignored, [from]: sequence },
    blocked: block ? [...(p.blocked ?? []), from] : p.blocked,
  }
}
export const receivesRequests = (p: Profile) => !!p.keys && (p.listening ?? !!p.peers?.length)
export const short = (s: string) => s.slice(0, 7) + '…' + s.slice(-6)
export function samePersona(a: Persona | undefined, b: Persona | undefined) {
  return !!a && !!b && a.name === b.name && a.bio === b.bio && a.avatar === b.avatar && a.nft === b.nft
}

// Public ledger validation is not a receipt from the other device.
export function profileStatus(
  p: Profile,
  address: string,
  published?: Persona
):
  | 'contactBlocked'
  | 'showProfile'
  | 'profilePending'
  | 'profileCurrent'
  | 'profileFailed'
  | 'profileChanged'
  | 'profilePrivate' {
  if (p.blocked?.includes(address)) return 'contactBlocked'
  if (!p.persona) return 'showProfile'
  if (p.pending?.to === address && p.pending.event?.kind === 'profile') return 'profilePending'
  if (samePersona(p.persona, published)) return 'profileCurrent'
  if (
    p.trouble?.to === address &&
    p.trouble.event?.kind === 'profile' &&
    samePersona(p.persona, p.trouble.event.value)
  )
    return 'profileFailed'
  return published ? 'profileChanged' : 'profilePrivate'
}

export function toggleBlock(p: Profile, address: string): Profile {
  const blocked = p.blocked ?? []
  if (blocked.includes(address))
    return { ...p, blocked: blocked.filter((a) => a !== address), coverage: undefined }
  if (!p.peers?.some((peer) => peer.card.account === address) || p.pending?.to === address)
    throw Error('Contact')
  const removed = new Set(
    p.letters
      ?.filter((l) => l.from === address || (l.event?.kind === 'space' && l.event.owner === address))
      .map((l) => l.hash)
  )
  return {
    ...markRead(p, address),
    groupUnread: p.groupUnread?.filter((h) => !removed.has(h)),
    readCandidates: p.readCandidates?.filter((h) => !removed.has(h)),
    blocked: [...blocked, address],
  }
}
export type ThreadEntry = Letter & { versions?: Letter[]; conflicts?: Letter[] }
// Only an authenticated message by the same author on the same route can
// supersede a known revision. Preserve competing branches for inspection.
export function timeline(letters: Letter[]): ThreadEntry[] {
  const messages: ThreadEntry[] = []
  const roots = new Map<string, ThreadEntry>()
  for (const letter of collapseFragments(letters)) {
    const edit = letter.event
    if (edit?.kind === 'space' || edit?.kind === 'read') continue
    if (edit?.kind !== 'edit') {
      const entry = { ...letter }
      messages.push(entry)
      if (!edit && !letter.parts) roots.set(letter.hash, entry)
      continue
    }
    const root = roots.get(edit.previous)
    if (
      !root ||
      root.from !== letter.from ||
      root.to !== letter.to ||
      order(root.versions?.[0] ?? root, letter) >= 0
    )
      continue
    const revision = { ...letter, event: undefined, text: edit.text }
    roots.set(letter.hash, root)
    if (root.hash !== edit.previous) {
      ;(root.conflicts ??= []).push(revision)
      continue
    }
    if (!root.versions) root.versions = [{ ...root }]
    root.versions.push(revision)
    Object.assign(root, revision)
  }
  return messages.sort(order)
}
// A read confirmation travels in reverse and refers to one specific delivery, including its revision.
export function readIndex(p: Profile) {
  const byHash = new Map(p.letters?.map((l) => [l.hash, l]))
  const read = new Map<string, Letter>()
  for (const l of p.letters ?? []) {
    if (l.event?.kind !== 'read') continue
    const x = byHash.get(l.event.message)
    if (x && x.to === l.from && x.from === l.to && order(x, l) < 0 && !read.has(x.hash)) read.set(x.hash, l)
  }
  return read
}
export function canAcknowledge(p: Profile, hash: string, to: string) {
  const x = p.letters?.find((l) => l.hash === hash)
  if (
    !x ||
    x.from !== to ||
    x.to !== p.account ||
    p.hiddenPeers?.includes(to) ||
    p.blocked?.includes(to) ||
    !p.peers?.some((v) => v.card.account === to) ||
    readIndex(p).has(hash)
  )
    return false
  if (x.event?.kind === 'space') return x.event.action === 'post'
  return timeline(p.letters ?? []).some((l) => l.hash === hash && !l.event)
}
export function hideKey(item: ThreadEntry) {
  const e = item.event
  const batch = item.parts?.batch ?? (e?.kind === 'fragment' ? e.batch : undefined)
  if (batch) return [item.from, item.to, batch].join('.')
  if (e?.kind === 'space' && e.action === 'post' && e.batch)
    return [item.from, e.owner, e.id, e.channel, e.batch].join('.')
  return item.versions?.[0]?.hash ?? item.hash
}
export function hideMessage(p: Profile, item: ThreadEntry, hide: boolean): Profile {
  const hidden = new Set(p.hiddenMessages)
  if (hide) hidden.add(hideKey(item))
  else hidden.delete(hideKey(item))
  return {
    ...p,
    hiddenMessages: [...hidden],
    unread: p.unread?.filter((h) => h !== item.hash),
    groupUnread: p.groupUnread?.filter((h) => h !== item.hash),
    readCandidates: p.readCandidates?.filter((h) => h !== item.hash),
  }
}
export function canEdit(previous: string, text: string) {
  try {
    encodeEvent({ kind: 'edit', previous, text })
    return true
  } catch {
    return false
  }
}
export function searchHistory(letters: ThreadEntry[], query: string) {
  const term = query.trim().toLowerCase()
  if (!term) return letters
  return letters.filter((letter) => letter.text.toLowerCase().includes(term))
}
// Reuse the original encrypted local contact record. Never put this label
// in Persona, contact cards, or an outgoing profile event.
export function aliasFor(p: Profile, address: string) {
  const value = p.contacts.find((x) => x.body === address)?.title
  return value && clean(value, 80) ? value : undefined
}
export function setAlias(p: Profile, address: string, value: string): Profile {
  const title = value.trim()
  if (!clean(title, 80) || !p.peers?.some((peer) => peer.card.account === address))
    throw Error('Invalid alias')
  const contacts = p.contacts.filter((x) => x.body !== address)
  if (title) contacts.unshift({ title, body: address })
  return { ...p, contacts }
}
export function conversations(p: Profile, query = '') {
  const last = new Map<string, Letter>(),
    profiles = new Map<string, Persona>(),
    sent = new Map<string, Persona>()
  for (const x of timeline(p.letters ?? [])) {
    const incoming = x.to === p.account
    const address = incoming ? x.from : x.to
    last.set(address, x)
    if (x.event?.kind === 'profile') (incoming ? profiles : sent).set(address, x.event.value)
  }
  const q = query.trim().toLowerCase()
  return (p.peers ?? [])
    .map((peer) => {
      const address = peer.card.account,
        persona = profiles.get(address)
      const alias = aliasFor(p, address)
      const name = alias || persona?.name || short(address)
      const published = sent.get(address)
      const state: 'failed' | 'expired' | 'pending' | undefined =
        p.pending?.to === address && p.pending.event?.kind !== 'space'
          ? 'pending'
          : p.trouble?.to === address && p.trouble.event?.kind !== 'space'
            ? p.trouble.state
            : undefined
      return {
        peer,
        address,
        name,
        alias,
        persona,
        state,
        last: last.get(address),
        concealed: !!last.has(address) && !!p.hiddenMessages?.includes(hideKey(last.get(address)!)),
        published,
        hidden: !!p.hiddenPeers?.includes(address),
        sharing: profileStatus(p, address, published),
      }
    })
    .filter((x) => [x.address, x.name, x.persona?.name].some((s) => s?.toLowerCase().includes(q)))
    .sort(
      (a, b) =>
        Number(!!b.state) - Number(!!a.state) ||
        (a.last && b.last ? order(b.last, a.last) : Number(!!b.last) - Number(!!a.last)) ||
        a.name.localeCompare(b.name)
    )
}

type Conversation = ReturnType<typeof conversations>[number]

export function needsPublicProfile(contact: Conversation) {
  return !contact.persona && contact.sharing !== 'contactBlocked'
}

// Choose the whole received profile, even when its bio is blank or its avatar is a
// classic icon. An in-flight public read can finish after an encrypted update.
export function displayContact(contact: Conversation, published?: PublicIdentity) {
  const fallback = needsPublicProfile(contact) ? published : undefined
  const details = contact.persona ?? fallback?.fields
  const sharedName = details?.name || undefined
  return {
    ...contact,
    name: contact.alias || sharedName || short(contact.address),
    sharedName,
    about: details?.bio,
    avatar: {
      account: contact.address,
      index: contact.persona?.avatar ?? parseInt(contact.peer.pin.slice(0, 2), 16) % 6,
      nft: contact.persona?.nft,
      publicToken: fallback?.token,
    },
  }
}
