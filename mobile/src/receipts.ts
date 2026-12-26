import { collapseFragments } from './fragment.ts'
import type { Profile } from './core.ts'
import { canAcknowledge } from './social.ts'
import { privateMode, realm, walletId } from './realms.ts'

export const dailyReads = 100
const rippleEpoch = 946684800
const dayAt = (ms: number) => Math.floor((ms / 1000 - rippleEpoch) / 86400)

export function readsEnabled(p: Profile) {
  const after = p.autoReadAfter
  if (!after || !Number.isSafeInteger(after) || after <= 0) return false
  if (!p.mainnet) return !p.realReadPermit
  const permit = p.realReadPermit
  return (
    privateMode && permit?.wallet === walletId(p) && permit.limit === dailyReads && permit.after === after
  )
}

// Scope the preference to one identity without switching the active account.
export function configureReads(p: Profile, id: string, after?: number): Profile {
  const list = [p, ...(p.otherWallets ?? [])]
  const matches = list.filter((x) => walletId(x) === id)
  const target = matches[0]
  if (matches.length !== 1 || !target?.keys || !target.account || realm(target) !== realm(p))
    throw Error('Wallet changed')
  if (after !== undefined && (!Number.isSafeInteger(after) || after < 1 || (target.mainnet && !privateMode)))
    throw Error('Invalid authorization')
  const next: Profile = {
    ...target,
    autoReadAfter: after,
    readCandidates: undefined,
    realReadPermit: target.mainnet && after ? { wallet: id, after, limit: dailyReads } : undefined,
  }
  if (target === p) return next
  return { ...p, otherWallets: p.otherWallets!.map((w) => (w === target ? next : w)) }
}

export function readsLeft(p: Profile, day = dayAt(Date.now())) {
  const usage = p.realReadUsage
  if (usage === undefined) return dailyReads
  if (
    !usage ||
    usage.wallet !== walletId(p) ||
    !Number.isSafeInteger(usage.day) ||
    usage.day < 1 ||
    !Number.isSafeInteger(usage.used) ||
    usage.used < 1 ||
    usage.used > dailyReads ||
    usage.day > day
  )
    return 0
  return usage.day === day ? dailyReads - usage.used : dailyReads
}

// A signed attempt consumes a slot even if submission times out. Persist the
// updated meter together with the exact signed bytes before any network write.
export function reserveRead(p: Profile, result: any, ledger: number, now = Date.now()) {
  const closed = result?.ledger?.close_time
  if (
    !p.mainnet ||
    !readsEnabled(p) ||
    !Number.isSafeInteger(ledger) ||
    ledger <= p.autoReadAfter! ||
    result?.validated !== true ||
    result.ledger_index !== ledger ||
    result.ledger?.ledger_index !== ledger ||
    !Number.isSafeInteger(closed) ||
    closed <= 0 ||
    !Number.isFinite(now) ||
    Math.abs(now / 1000 - rippleEpoch - closed) > 120
  )
    throw Error('Unverified receipt ledger')
  const day = Math.floor(closed / 86400)
  const left = readsLeft(p, day)
  if (!left || day !== dayAt(now)) throw Error('Receipt limit')
  return { wallet: walletId(p), day, used: dailyReads - left + 1 }
}

// Local unread badges are cleared as soon as a thread opens. Receipt eligibility
// survives that change, but is never inferred from the entire chat history.
export function trackReceipts(before: Profile, next: Profile): Profile {
  const after = before.autoReadAfter
  if (!readsEnabled(before) || !after) return next
  const candidates = new Set(before.readCandidates)
  const known = new Set(
    collapseFragments(before.letters ?? [])
      .filter((l) => l.event?.kind !== 'fragment')
      .map((l) => l.hash)
  )
  const fresh = new Set(next.unread)
  for (const x of collapseFragments(next.letters ?? [])) {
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
    !readsEnabled(p) ||
    (p.mainnet && !readsLeft(p)) ||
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
  const message = collapseFragments(p.letters ?? []).find((x) => x.hash === hash)
  if (
    !message ||
    message.event ||
    (message.parts &&
      p.hiddenMessages?.includes([message.from, message.to, message.parts.batch].join('.'))) ||
    message.ledger <= p.autoReadAfter ||
    !canAcknowledge(p, hash, message.from)
  )
    return
  return p.peers?.find((peer) => peer.card.account === message.from)
}
