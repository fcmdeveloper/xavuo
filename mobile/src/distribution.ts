import { validPlan } from './validPlan.ts'
export { validPlan } from './validPlan.ts'
import { groupPeer, type Delivery } from './groups.ts'
import type { Profile } from './core.ts'
import { send, sync, type Active, type Save } from './transport.ts'
import type { Entropy } from './envelope.ts'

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
