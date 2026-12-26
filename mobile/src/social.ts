import { markRead } from './unread.ts'
import { parseSpace, spacePayload } from './groups.ts'
import { hex, utf8 } from '@scure/base'
import type { Invitation, Letter, Peer, Persona, Profile, SocialEvent } from './core.ts'
import { open, pair } from './envelope.ts'

export const avatars = ['orbit', 'peaks', 'bloom', 'tide', 'moon', 'kite'] as const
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
    Number.isInteger(v.avatar) &&
    v.avatar >= 0 &&
    v.avatar < avatars.length
  )
}
// Only these fields can leave the vault. All variants occupy the same space.
export function encodeEvent(event: SocialEvent) {
  let raw: string
  if (event.kind === 'space') raw = spacePayload(event)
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
    raw = JSON.stringify(['profile', name, bio, avatar])
  } else throw Error('Event')
  return raw + ' '.repeat(640 - utf8.decode(raw).length)
}
export function readLetter(p: Profile, peer: Peer, from: string, to: string, frame: Uint8Array) {
  const { id, text, structured } = open(p, peer, from, to, frame)
  if (!structured) return { id, text }
  const values = JSON.parse(text)
  const [kind, name, bio, avatar] = values
  const event: SocialEvent =
    kind === 'space'
      ? parseSpace(values)
      : kind === 'request'
        ? { kind }
        : kind === 'edit'
          ? { kind, previous: name, text: bio }
          : { kind, value: { name, bio, avatar } }
  if (encodeEvent(event) !== text) throw Error('Event encoding')
  return { id, text: '', event }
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
export function aliasFor(p: Profile, account: string) {
  return p.contacts.find((x) => x.body === account)?.title
}
export function setAlias(p: Profile, account: string, title: string): Profile {
  const alias = title.trim()
  if (!clean(alias, 80)) throw Error('Alias')
  const contacts = [...p.contacts]
  const index = contacts.findIndex((x) => x.body === account)
  if (index >= 0) contacts.splice(index, 1)
  if (alias) contacts.unshift({ title: alias, body: account })
  return { ...p, contacts }
}
export function samePersona(a: Persona | undefined, b: Persona | undefined) {
  return !!a && !!b && a.name === b.name && a.bio === b.bio && a.avatar === b.avatar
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
  return { ...markRead(p, address), blocked: [...blocked, address] }
}
export type ThreadEntry = Letter & { versions?: Letter[]; conflicts?: Letter[] }
// Only an authenticated message by the same author on the same route can
// supersede a known revision. Preserve competing branches for inspection.
export function timeline(letters: Letter[]): ThreadEntry[] {
  const messages: ThreadEntry[] = []
  const roots = new Map<string, ThreadEntry>()
  for (const letter of letters) {
    const edit = letter.event
    if (edit?.kind === 'space') continue
    if (edit?.kind !== 'edit') {
      const entry = { ...letter }
      messages.push(entry)
      if (!edit) roots.set(letter.hash, entry)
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
      const sharedName = alias && alias !== persona?.name ? persona?.name : undefined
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
        sharedName,
        persona,
        state,
        last: last.get(address),
        published,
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
