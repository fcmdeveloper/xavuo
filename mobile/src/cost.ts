import type { Request } from './transport.ts'
export const drops = (n: unknown) => {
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
export async function snapshot(call: Request, address: string, min: number) {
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
    locator: data.WalletLocator,
    sequence: data.Sequence,
    ledger: ledger.seq as number,
    balance,
    reserve,
    available: balance > reserve ? balance - reserve : 0n,
  }
}

export async function readWallet(call: Request, address: string, min: number) {
  const data = await snapshot(call, address, min)
  if (!data) return null
  const { sequence, locator, ...wallet } = data
  return wallet
}
export class InsufficientFunds extends Error {}
export class HighFee extends Error {}
export async function quoteFee(call: Request) {
  const fee = (await call('fee')).drops?.open_ledger_fee
  if (typeof fee !== 'string' || !/^(?:[1-9][0-9]?|100)$/.test(fee)) throw new HighFee()
  return fee
}
export function cost(count: number, fee: string) {
  if (!Number.isSafeInteger(count) || count < 1 || !/^(?:[1-9][0-9]?|100)$/.test(fee)) throw new HighFee()
  return BigInt(count) * (1n + drops(fee))
}
export async function checkFunds(
  call: Request,
  address: string,
  min: number,
  count: number,
  fixedFee?: string
) {
  const wallet = await snapshot(call, address, min)
  if (!wallet) throw new InsufficientFunds()
  const fee = fixedFee ?? (await quoteFee(call))
  if (wallet.available < cost(count, fee)) throw new InsufficientFunds()
  const { sequence, ledger } = wallet
  if (!Number.isSafeInteger(sequence) || sequence < 1 || sequence > 0xffffffff) throw Error('Sequence')
  return { fee, sequence, ledger }
}
