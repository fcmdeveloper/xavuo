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
// Only these fields can leave the vault. Both variants occupy the same space.
export function encodeEvent(event: SocialEvent) {
  let raw: string
  if (event.kind === 'request') raw = JSON.stringify(['request'])
  else if (event.kind === 'profile' && validPersona(event.value)) {
    const { name, bio, avatar } = event.value
    raw = JSON.stringify(['profile', name, bio, avatar])
  } else throw Error('Event')
  return raw + ' '.repeat(640 - utf8.decode(raw).length)
}
export function readLetter(p: Profile, peer: Peer, from: string, to: string, frame: Uint8Array) {
  const { id, text, structured } = open(p, peer, from, to, frame)
  if (!structured) return { id, text }
  const [kind, name, bio, avatar] = JSON.parse(text)
  const event: SocialEvent = kind === 'request' ? { kind } : { kind, value: { name, bio, avatar } }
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
export function conversations(p: Profile, query = '') {
  const last = new Map<string, Letter>(),
    profiles = new Map<string, Persona>()
  for (const x of p.letters ?? []) {
    const incoming = x.to === p.account
    const address = incoming ? x.from : x.to
    last.set(address, x)
    if (incoming && x.event?.kind === 'profile') profiles.set(address, x.event.value)
  }
  const q = query.trim().toLowerCase()
  return (p.peers ?? [])
    .map((peer) => {
      const address = peer.card.account,
        persona = profiles.get(address)
      const name = aliasFor(p, address) || persona?.name || short(address)
      const state: 'failed' | 'expired' | 'pending' | undefined =
        p.pending?.to === address ? 'pending' : p.trouble?.to === address ? p.trouble.state : undefined
      return { peer, address, name, persona, state, last: last.get(address) }
    })
    .filter((x) => [x.address, x.name, x.persona?.name].some((s) => s?.toLowerCase().includes(q)))
    .sort(
      (a, b) =>
        Number(!!b.state) - Number(!!a.state) ||
        (a.last && b.last ? order(b.last, a.last) : Number(!!b.last) - Number(!!a.last)) ||
        a.name.localeCompare(b.name)
    )
}
