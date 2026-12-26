import type { Profile } from './core.ts'
import { walletId, realm } from './realms.ts'
import type { Request } from './transport.ts'
import { snapshot, xrp } from './cost.ts'
import { readLines } from './trust.ts'
import { readNFTs } from './nfts.ts'

// Work on a flat list. Never carry a sibling's keys into a single-wallet backup.
function split(p: Profile, id: string) {
  const { otherWallets = [], ...current } = p
  if (otherWallets.some((w) => w.otherWallets !== undefined)) throw Error('Nested wallets')
  const all = [current, ...otherWallets]
  const targets = all.filter((w) => w.account && walletId(w) === id)
  if (targets.length !== 1 || realm(targets[0]) !== realm(p)) throw Error('Wallet changed')
  return { target: targets[0], others: all.filter((w) => w !== targets[0]) }
}
export const backupWallet = (p: Profile, id: string) => split(p, id).target
export function pendingWrites(w: Profile) {
  return !!(
    w.paymentJob ||
    w.publicJob ||
    w.trustJob ||
    w.vaultJob ||
    w.pending ||
    w.outbox?.length ||
    w.groupQueue?.length
  )
}
export function withoutWallet(p: Profile, id: string): Profile {
  const { others } = split(p, id)
  // Preserve the active account if possible. Never activate a different network.
  const next = others.find((w) => realm(w) === realm(p))
  return {
    ...(next ?? {
      ...(p.mainnet ? { mainnet: true as const } : {}),
      account: '',
      pin: '',
      contacts: [],
      notes: [],
      groups: [],
      messages: [],
    }),
    otherWallets: others.filter((w) => w !== next),
  }
}
export async function authorizeRemoval(
  p: Profile,
  id: string,
  verify: () => Promise<boolean>,
  current: () => boolean,
  commit: (next: Profile) => Promise<void>
) {
  if (!current()) throw Error('Inactive')
  const next = withoutWallet(p, id)
  if (!(await verify())) return false
  if (!current()) throw Error('Inactive')
  await commit(next)
  return true
}
export type Holdings =
  | { funded: false }
  | { funded: true; balance: string; tokens: number | null; nfts: number | null; hasValue: boolean }
// Read at one validated height. A failed query never becomes a zero balance.
export async function holdings(call: Request, account: string, min: number): Promise<Holdings> {
  const w = await snapshot(call, account, min)
  if (!w) return { funded: false }
  const tokens = await readLines(call, account, w.ledger)
    .then(
      (lines) =>
        lines.filter((l) => {
          if (!/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(l.balance)) throw Error('Balance')
          return !l.balance.startsWith('-') && /[1-9]/.test(l.balance.split(/[eE]/)[0])
        }).length
    )
    .catch(() => null)
  const nfts = await readNFTs(call, account, w.ledger)
    .then((list) => list.length)
    .catch(() => null)
  return {
    funded: true,
    balance: xrp(w.balance),
    tokens,
    nfts,
    hasValue: w.balance > 0n || !!tokens || !!nfts,
  }
}
