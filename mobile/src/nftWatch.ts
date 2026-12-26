import { isValidClassicAddress } from 'ripple-address-codec'
import { selected } from './realms.ts'
import { network } from './transport.ts'
import { readNFTs } from './nfts.ts'
import type { Token } from './nfts.ts'
export type WatchAddress = { network: 'Mainnet' | 'Testnet'; address: string }
export function watchAddress(network: WatchAddress['network'], input: string): WatchAddress {
  const address = input.trim()
  if ((network !== 'Mainnet' && network !== 'Testnet') || !isValidClassicAddress(address))
    throw Error('Address')
  return { network, address }
}
export function avatarWallets(list: WatchAddress[], network: WatchAddress['network'], account: string) {
  return [
    ...new Set(
      list
        .filter(
          (item) =>
            item.network === network && item.address !== account && isValidClassicAddress(item.address)
        )
        .map((item) => item.address)
    ),
  ]
}
export function watchKey(item: WatchAddress) {
  return item.network + '.' + item.address
}
export function addWatch(list: WatchAddress[], item: WatchAddress) {
  const valid = watchAddress(item.network, item.address)
  return list.some((x) => watchKey(x) === watchKey(valid)) ? list : [...list, valid]
}
// Only the selected network is queried and no watched address can become a signing identity.
export async function watchNFTs(
  item: WatchAddress,
  signal: AbortSignal
): Promise<{ tokens: Token[]; ledger: number }> {
  const { network: expected, address } = watchAddress(item.network, item.address)
  if (signal.aborted || selected() !== expected) throw Error('Inactive network')
  return network(
    () => !signal.aborted && selected() === expected,
    async (call, ledger) => ({ tokens: await readNFTs(call, address, ledger), ledger }),
    true
  )
}
