import type { Profile } from './core.ts'
import { privateMode, walletId } from './realms.ts'

type Permit = { wallet: string; id: string; limit: number | null }
export type InstantSettings = {
  instantPermit?: Permit
  instantUsage?: { wallet: string; day: number; used: number }
}
const validLimit = (n: number | null) => n === null || (Number.isSafeInteger(n) && n >= 1 && n <= 999999)
const dayAt = (ms: number) => Math.floor(ms / 86400000)

export function instantPermit(p: Profile) {
  const permit = p.instantPermit
  if (
    p.mainnet &&
    privateMode &&
    p.keys &&
    permit &&
    permit.wallet === walletId(p) &&
    /^[0-9a-f]{32}$/.test(permit.id) &&
    validLimit(permit.limit)
  )
    return permit
}
export function configureInstant(
  p: Profile,
  wallet: string,
  setting?: { id: string; limit: number | null }
): Profile {
  const matches = [p, ...(p.otherWallets ?? [])].filter((w) => walletId(w) === wallet)
  const target = matches[0]
  if (!privateMode || !p.mainnet || matches.length !== 1 || !target.mainnet || !target.keys)
    throw Error('Wallet changed')
  const next = { ...target, instantPermit: setting ? { ...setting, wallet } : undefined }
  if (setting && !instantPermit(next)) throw Error('Invalid permission')
  return target === p ? next : { ...p, otherWallets: p.otherWallets!.map((w) => (w === target ? next : w)) }
}
export function usedToday(p: Profile, day = dayAt(Date.now())) {
  const usage = p.instantUsage
  if (!usage) return 0
  if (
    usage.wallet !== walletId(p) ||
    !Number.isSafeInteger(usage.used) ||
    usage.used < 1 ||
    !Number.isSafeInteger(usage.day) ||
    usage.day < 1 ||
    usage.day > day
  )
    return Infinity
  return usage.day === day ? usage.used : 0
}
// Meter signed attempts on the validated ledger's UTC day, even after a timeout.
// Turning permission off and back on must never reset the counter.
export function reserveInstant(
  p: Profile,
  id: string,
  remaining: number,
  result: any,
  ledger: number,
  now = Date.now()
) {
  const permit = instantPermit(p)
  const closed = result?.ledger?.close_time
  if (
    !permit ||
    permit.id !== id ||
    !Number.isInteger(remaining) ||
    remaining < 1 ||
    remaining > 8 ||
    result?.validated !== true ||
    result.ledger_index !== ledger ||
    result.ledger?.ledger_index !== ledger ||
    !Number.isSafeInteger(closed) ||
    closed <= 0 ||
    !Number.isFinite(now) ||
    Math.abs(now / 1000 - 946684800 - closed) > 120
  )
    throw Error('Unverified automatic spend')
  const day = dayAt((closed + 946684800) * 1000)
  const used = usedToday(p, day)
  if (!Number.isSafeInteger(used + remaining) || (permit.limit !== null && used + remaining > permit.limit))
    throw Error('Daily message limit')
  return { wallet: permit.wallet, day, used: used + 1 }
}
