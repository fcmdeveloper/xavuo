import type { Profile, Peer } from './core.ts'
import { walletId } from './realms.ts'
import { room, sessionMode } from './epochs.ts'
import { postPlan, groupPeer, type Space, type Delivery } from './groups.ts'
import { utf8 } from '@scure/base'
import { maxBytes } from './envelope.ts'

export const maxQueued = 32
type Text = { id: string; wallet: string; scope: string; text: string; paused?: true }
export type Outgoing = Text &
  ({ kind: 'direct'; to: string; pin: string } | { kind: 'channel'; batch: string; audience: string })
export type Edit = { add: Outgoing } | { id: string; action: 'drop' | 'pause' | 'resume' }
let serial = 0
function base(p: Profile, scope: string, text: string): Text {
  if (!p.keys || !scope || !text.trim() || utf8.decode(text).length > maxBytes) throw Error('Invalid message')
  return { id: Date.now().toString(36) + '-' + (++serial).toString(36), wallet: walletId(p), scope, text }
}
export const channelScope = (s: Pick<Space, 'owner' | 'id'>, name: string) =>
  JSON.stringify([s.owner, s.id, name])
export function directText(p: Profile, peer: Peer, text: string): Outgoing {
  return { ...base(p, peer.card.account, text), kind: 'direct', to: peer.card.account, pin: peer.pin }
}
export function recipient(p: Profile, m: Outgoing) {
  const target = m.kind === 'direct' && p.peers?.find((x) => x.card.account === m.to && x.pin === m.pin)
  if (!target || m.wallet !== walletId(p) || p.blocked?.includes(target.card.account))
    throw Error('Recipient changed')
  return target
}
function audience(p: Profile, s: Space, plan: Delivery[]) {
  const mode = sessionMode(p, s)
  if (p.mainnet || !plan.length || (mode !== 'individual' && mode !== 'mls')) throw Error('Group changed')
  const live = mode === 'mls' ? room(p, s).live : undefined
  return JSON.stringify([
    mode,
    live?.group,
    live?.epoch,
    s.gate,
    plan.map(({ to, event }) => {
      const peer = groupPeer(p, to, event)
      if (!peer) throw Error('Recipient unavailable')
      return [to, peer.pin, event.prior]
    }),
  ])
}
export function channelText(p: Profile, s: Space, name: string, text: string, batch: string) {
  const plan = postPlan(p, s, name, text, batch)
  const message: Outgoing = {
    ...base(p, channelScope(s, name), text),
    kind: 'channel',
    batch,
    audience: audience(p, s, plan),
  }
  return { plan, message }
}
export function recheckPlan(p: Profile, s: Space, name: string, m: Outgoing) {
  if (m.kind !== 'channel' || m.scope !== channelScope(s, name) || m.wallet !== walletId(p))
    throw Error('Wrong channel')
  const plan = postPlan(p, s, name, m.text, m.batch)
  if (m.audience !== audience(p, s, plan)) throw Error('Audience changed')
  return plan
}
export function editOutbox(p: Profile, edit: Edit): Profile {
  const rows = p.outbox ?? []
  if ('add' in edit) {
    const m = edit.add
    if (m.wallet !== walletId(p) || rows.length >= maxQueued || rows.some((x) => x.id === m.id))
      throw Error('Queue unavailable')
    return { ...p, outbox: [...rows, m] }
  }
  const outbox = rows.flatMap((x) =>
    x.id !== edit.id
      ? [x]
      : edit.action === 'drop'
        ? []
        : [{ ...x, paused: edit.action === 'pause' ? (true as const) : undefined }]
  )
  return { ...p, outbox: outbox.length ? outbox : undefined }
}
export function head(p: Profile, scope: string) {
  if (p.pending || p.paymentJob || p.publicJob || p.trustJob || p.vaultJob || p.groupQueue?.length || !p.keys)
    return
  const first = p.outbox?.find((m) => m.scope === scope)
  if (first && !first.paused && first.wallet === walletId(p)) return first
}
// A network operation may have started before the user typed the next message.
// Rebase only the local FIFO on the serialized storage lane. The signed envelope
// and removal of its unsigned source must be one authenticated profile write.
export function reconcileQueue(latest: Profile, next: Profile, claim?: string): Profile {
  if (walletId(next) !== walletId(latest)) {
    if (claim) throw Error('Wallet changed')
    return {
      ...next,
      otherWallets: next.otherWallets?.map((w) =>
        walletId(w) === walletId(latest) ? { ...w, outbox: latest.outbox } : w
      ),
    }
  }
  const merged = next.outbox === latest.outbox ? next : { ...next, outbox: latest.outbox }
  if (!claim) {
    const q = latest.pending
    if (q && next.trouble?.hash === q.hash && !next.pending) {
      const e = q.event
      const scope = e?.kind === 'space' && e.action === 'post' ? channelScope(e, e.channel) : q.to
      const waiting = merged.outbox?.find((x) => x.scope === scope)
      if (waiting) return editOutbox(merged, { id: waiting.id, action: 'pause' })
    }
    return merged
  }
  const item = latest.outbox?.find((x) => x.id === claim)
  const q = next.pending
  if (!item || head(latest, item.scope) !== item || !q) throw Error('Stale message')
  if (item.kind === 'direct') {
    if (q.event || q.to !== item.to || q.text !== item.text) throw Error('Wrong recipient')
  } else if (
    q.event?.kind !== 'space' ||
    q.event.action !== 'post' ||
    q.event.batch !== item.batch ||
    channelScope(q.event, q.event.channel) !== item.scope
  )
    throw Error('Wrong publication')
  return editOutbox(merged, { action: 'drop', id: claim })
}
