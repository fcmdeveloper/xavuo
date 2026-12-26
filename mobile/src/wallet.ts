import type { Profile } from './core.ts'
import { network, type Active, type Request } from './transport.ts'

import { drops, readWallet } from './cost.ts'
export { readWallet, xrp } from './cost.ts'
export const wallet = (address: string, active: Active) =>
  network(active, (call, seq) => readWallet(call, address, seq), true)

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
