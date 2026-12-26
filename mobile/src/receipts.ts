import type { Profile } from './core.ts'
import { canAcknowledge } from './social.ts'

// Local unread badges are cleared as soon as a thread opens. Receipt eligibility
// survives that change, but is never inferred from the entire chat history.
export function trackReceipts(before: Profile, next: Profile): Profile {
  const after = before.autoReadAfter
  if (before.mainnet || !after || !Number.isSafeInteger(after) || after < 1) return next
  const candidates = new Set(before.readCandidates)
  const known = new Set(before.letters?.map((l) => l.hash))
  const fresh = new Set(next.unread)
  for (const x of next.letters ?? []) {
    if (x.from === next.account && x.event?.kind === 'read') candidates.delete(x.event.message)
    if (x.event?.kind === 'edit') candidates.delete(x.event.previous)
    if (
      x.ledger > after &&
      !known.has(x.hash) &&
      fresh.has(x.hash) &&
      !x.event &&
      x.to === next.account &&
      x.from !== next.account
    )
      candidates.add(x.hash)
  }
  return { ...next, readCandidates: candidates.size ? [...candidates] : undefined }
}

export function automaticPeer(p: Profile, hash: string) {
  if (
    p.mainnet ||
    !p.keys ||
    !p.autoReadAfter ||
    !p.readCandidates?.includes(hash) ||
    p.pending ||
    p.trustJob ||
    p.paymentJob ||
    p.publicJob ||
    p.vaultJob ||
    p.outbox?.some((item) => !item.paused) ||
    p.groupQueue?.length ||
    p.hiddenMessages?.includes(hash) ||
    p.trouble
  )
    return
  const message = p.letters?.find((x) => x.hash === hash)
  if (
    !message ||
    message.event ||
    message.ledger <= p.autoReadAfter ||
    !canAcknowledge(p, hash, message.from)
  )
    return
  return p.peers?.find((peer) => peer.card.account === message.from)
}
