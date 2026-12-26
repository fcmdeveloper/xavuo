import type { Profile } from './core.ts'
import { nodes, checkedLedger, financialKey } from './core.ts'
import { resetAvatars } from './avatarCache.ts'
import { appearance } from './avatars.ts'
import { privateMode } from './privateMode.ts'
export { privateMode }
export type Realm = 'Testnet' | 'Mainnet'
export const realm = (p?: Pick<Profile, 'mainnet'>): Realm => (p?.mainnet ? 'Mainnet' : 'Testnet')
export const walletId = (p: Profile) => realm(p) + '.' + p.account
export const wallets = (p: Profile) => [p, ...(p.otherWallets ?? [])].filter((x) => x.account)
// Only display data belongs in the quick picker. Do not query inactive accounts for avatars.
export function quickWallets(p: Profile) {
  if (!p.account) return []
  const local = wallets(p).filter((w) => realm(w) === realm(p))
  if (local.length < 2) return []
  return local.map((w) => ({
    account: w.account,
    name: w.persona?.name.trim() || '',
    avatar: w.persona?.avatar ?? 0,
    color: appearance(w).wallet,
    selected: walletId(w) === walletId(p),
    fundsOnly: w.recovery === 'funds',
  }))
}
export function walletLabel(p: Profile) {
  const name = p.persona?.name.trim()
  if (!name) return p.account.slice(0, 7) + '…' + p.account.slice(-6)
  const duplicate = p.otherWallets?.some(
    (w) => w.account && realm(w) === realm(p) && w.persona?.name.trim().toLowerCase() === name.toLowerCase()
  )
  return duplicate ? '…' + p.account.slice(-5) + ' · ' + name : name
}
export const hasRealKeys = (p: Profile) => wallets(p).some((w) => w.mainnet && financialKey(w))
export function switchWallet(p: Profile, network: Realm, account?: string, added?: Profile): Profile {
  if (network !== 'Mainnet' && network !== 'Testnet') throw Error('Network')
  const { otherWallets, ...old } = p
  const list = [
    ...(old.account || (old.nftWatch?.length && !added) ? [old] : []),
    ...(otherWallets ?? []),
  ].filter((w) => w.account || !added || realm(w) !== network)
  if (added) {
    if (
      !added.account ||
      !financialKey(added) ||
      added.otherWallets ||
      realm(added) !== network ||
      list.some((x) => walletId(x) === walletId(added))
    )
      throw Error('Duplicate or invalid wallet')
    list.unshift(!old.account && realm(old) === network ? { ...added, nftWatch: old.nftWatch } : added)
  }
  const next = list.find((x) => realm(x) === network && (account === undefined || account === x.account))
  if (!next && account !== undefined) throw Error('Unknown wallet')
  // An empty network is a picker, never a key or account for signing.
  return {
    ...(next ?? {
      ...(network === 'Mainnet' ? { mainnet: true as const } : {}),
      account: '',
      pin: '',
      messages: [],
      groups: [],
      notes: [],
      contacts: [],
    }),
    otherWallets: list.filter((x) => x !== next),
  }
}
export type Spend = {
  account: string
  destination: string
  text?: string
  fee: string
  part?: [number, number]
  kind: 'text' | 'read' | 'request' | 'edit' | 'profile'
}
export type PublicSpend = {
  kind: 'public'
  account: string
  fee: string
  previous: string
  change: import('./publicProfile.ts').Changes
}
type Confirm = (s: Spend | PublicSpend) => Promise<boolean>
let current: { account: string; network: Realm; confirm?: Confirm } | undefined
export function selectRuntime(p?: Profile, confirm?: Confirm) {
  resetAvatars()
  current = p ? { account: p.account, network: realm(p), confirm } : undefined
}
export const selected = (): Realm => current?.network ?? 'Testnet'
export const endpoints = (network: Realm) =>
  network === 'Mainnet' ? ['wss://s1.ripple.com/', 'wss://s2.ripple.com/'] : nodes
export const verifiedHeight = (raw: string, network: Realm) => checkedLedger(raw, network === 'Mainnet')
export function requireWallet(p: Profile) {
  if (!p.account || realm(p) !== selected() || (current && current.account !== p.account))
    throw Error('Inactive wallet')
}
export class CancelledSpend extends Error {}
export async function approveSpend(p: Profile, spend: Spend | PublicSpend, active: () => boolean) {
  requireWallet(p)
  const scope = current
  if (
    (spend.kind !== 'public' && !p.mainnet) ||
    (p.mainnet && !privateMode) ||
    !scope?.confirm ||
    !active() ||
    p.account !== spend.account ||
    !/^(?:[1-9][0-9]?|100)$/.test(spend.fee)
  )
    throw Error('Mainnet disabled')
  if (!(await scope.confirm(spend)) || scope !== current || !active()) throw new CancelledSpend()
}
