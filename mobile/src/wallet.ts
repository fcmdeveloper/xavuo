import type { Profile } from './core.ts'
import { network, type Active, type Request } from './transport.ts'

import { cost, drops, quoteFee, readWallet } from './cost.ts'
export { readWallet, xrp } from './cost.ts'
// Use the same quote and spending limit as a single direct delivery.
// An unavailable fee must not hide a successfully validated balance.
export async function walletSummary(call: Request, address: string, min: number) {
  const data = await readWallet(call, address, min)
  if (!data) return null
  const fee = await quoteFee(call).catch(() => undefined)
  if (!fee) return { ...data, estimate: undefined }
  const perMessage = cost(1, fee)
  return { ...data, estimate: { fee, perMessage, count: data.available / perMessage } }
}

export const wallet = (address: string, active: Active) =>
  network(active, (call, seq) => walletSummary(call, address, seq), true)

// Group digits without converting the ledger's integer amounts to floating point.
export function formatCount(count: bigint) {
  return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f')
}

export function usage(p: Profile) {
  let fees = 0n,
    sent = 0n,
    missing = 0
  for (const letter of p.letters ?? []) {
    if (letter.from !== p.account) continue
    sent++
    if (letter.fee === undefined) missing++
    else fees += drops(letter.fee)
  }
  return { fees, sent, missing }
}
