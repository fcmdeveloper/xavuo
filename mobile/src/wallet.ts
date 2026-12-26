import type { Profile } from './core.ts'
import { network, type Active, type Request } from './transport.ts'

const drops = (n: unknown) => {
  if (
    (typeof n === 'string' && /^(0|[1-9][0-9]{0,17})$/.test(n)) ||
    (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)
  )
    return BigInt(n)
  throw Error('Invalid amount')
}
export function xrp(n: bigint) {
  const fraction = String(n % 1000000n)
    .padStart(6, '0')
    .replace(/0+$/, '')
  return String(n / 1000000n) + (fraction ? '.' + fraction : '') + ' XRP'
}
export async function readWallet(call: Request, address: string, min: number) {
  const ledger = (await call('server_state')).state?.validated_ledger
  if (!Number.isSafeInteger(ledger?.seq) || ledger.seq < min) throw Error('Ledger')
  const result = await call('account_info', { account: address, ledger_index: ledger.seq })
  if (result === null) return null
  const data = result.account_data
  if (result.validated !== true || result.ledger_index !== ledger.seq || data?.Account !== address)
    throw Error('Account')
  const balance = drops(data.Balance)
  const reserve = drops(ledger.reserve_base) + drops(ledger.reserve_inc) * drops(data.OwnerCount)
  return {
    ledger: ledger.seq as number,
    balance,
    reserve,
    available: balance > reserve ? balance - reserve : 0n,
  }
}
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
