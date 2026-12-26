import { checkOutgoing } from './epochs.ts'
import type { Profile } from './core.ts'
import {
  detailsPlan,
  groupPeer,
  postPlan,
  rosterPlan,
  directory,
  authorize,
  sameSpace,
  spacePayload,
  type Delivery,
} from './groups.ts'
import { send, sync, type Active, type Save } from './transport.ts'
import type { Entropy } from './envelope.ts'

export function validPlan(p: Profile, queue: Delivery[]) {
  if (!queue.length || p.vaultJob || p.trustJob || p.pending) return false
  try {
    const e = queue[0].event
    const space = directory(p).spaces.find((s) => sameSpace(s, e))
    if (!space) return false
    if (e.action === 'post') checkOutgoing(p, space, e)
    const remove = queue.at(-1)!
    const removing = remove.event.action === 'remove'
    const current =
      e.action === 'post' && e.batch
        ? postPlan(p, space, e.channel, e.body, e.batch, e.ballot, e.mls)
        : e.action === 'details'
          ? detailsPlan(p, space)
          : e.action === 'roster'
            ? rosterPlan(p, space, removing ? remove.to : undefined)
            : []
    if (e.action === 'details') for (const d of current) authorize(p, d.to, d.event)
    if (removing) {
      authorize(p, remove.to, remove.event)
      current.push(remove)
    }
    if (!current.length) return false
    const outstanding = current.filter(
      (item) =>
        !p.letters?.some(
          (l) =>
            l.from === p.account &&
            l.to === item.to &&
            l.event?.kind === 'space' &&
            l.event.action === 'post' &&
            item.event.action === 'post' &&
            sameSpace(l.event, item.event) &&
            l.event.batch === item.event.batch
        )
    )
    return (
      outstanding.length === queue.length &&
      outstanding.every(
        ({ to, event }, i) => to === queue[i].to && spacePayload(event) === spacePayload(queue[i].event)
      )
    )
  } catch {
    return false
  }
}

// Only a foreground button press starts a batch. Never sign another delivery
// until the preceding hash has been reconciled from validated history.
export async function distribute(
  profile: Profile,
  plan: Delivery[],
  entropy: Entropy,
  active: Active,
  save: Save,
  started: () => void,
  io = { sync, send, pause: () => new Promise<void>((r) => setTimeout(r, 2200)) }
) {
  let p = profile
  let queue = plan
  if (
    !queue.length ||
    p.pending ||
    p.vaultJob ||
    p.trustJob ||
    (p.groupQueue?.length && p.groupQueue !== plan)
  )
    throw Error('Busy')
  let first = true
  while (active()) {
    let check = await io.sync(p, active)
    if (!active()) return
    p = check.profile
    await save(p)
    if (!active() || check.more || p.pending || !validPlan(p, queue)) throw Error('Changed')
    const { to, event } = queue[0]
    const peer = groupPeer(p, to, event)
    if (!peer) throw Error('Unavailable')
    let saved: Profile | undefined
    await io.send(p, peer, event, entropy, active, async (next) => {
      if (!active() || !next.pending) throw Error('Stopped')
      saved =
        queue.length > 1 || p.groupQueue
          ? { ...next, groupQueue: [{ to, event, hash: next.pending.hash }, ...queue.slice(1)] }
          : next
      await save(saved)
      if (active() && first) started()
      first = false
    })
    if (!active() || !saved || queue.length === 1) return
    p = saved
    for (let tries = 0; p.pending && active() && tries < 10; tries++) {
      await io.pause()
      if (!active()) return
      check = await io.sync(p, active)
      if (!active()) return
      p = check.profile
      await save(p)
      if (check.more || check.outcome === 'failed' || check.outcome === 'expired') throw Error('Paused')
    }
    if (!active() || p.pending) return
    if (p.groupQueue?.length !== queue.length - 1) throw Error('Unconfirmed')
    queue = p.groupQueue
  }
}
