import { checkOutgoing } from './epochs.ts'
import type { Profile } from './core.ts'
import {
  orderPlan,
  individualMode,
  detailsPlan,
  postPlan,
  rosterPlan,
  directory,
  authorize,
  sameSpace,
  spacePayload,
  type Delivery,
} from './groups.ts'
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
        : e.action === 'order'
          ? orderPlan(p, space, e.names, e.version)
          : e.action === 'individual'
            ? individualMode(p, space, e.group).plan
            : e.action === 'details'
              ? detailsPlan(p, space)
              : e.action === 'roster'
                ? rosterPlan(p, space, removing ? remove.to : undefined)
                : []
    if (e.action === 'details' || e.action === 'individual')
      for (const d of current) authorize(p, d.to, d.event)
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
