import { bill, proofFor } from './invoices.ts'
import { financialKey } from './core.ts'
import { isValidClassicAddress } from 'ripple-address-codec'
import { encode } from 'ripple-binary-codec'
import type { Profile } from './core.ts'
import type { Request } from './transport.ts'
import { drops, InsufficientFunds, quoteFee, xrp } from './cost.ts'
import { readLines, type Line, currencyName } from './trust.ts'
import { readNFTs } from './nfts.ts'
import { realm } from './realms.ts'

export type PaymentJob = {
  directTo?: string
  invoice?: string
  hash: string
  first: number
  last: number
  sequence: number
  type: string
}
export type Intent =
  | { kind: 'pay'; to: string; tag: string; value: string; asset?: { currency: string; issuer: string } }
  | { kind: 'gift'; to: string; token: string }
  | { kind: 'accept' | 'cancel'; owner: string; offer: string }
export type Gift = { owner: string; to: string; id: string; token: string }
export type Reason =
  | 'billUnknown'
  | 'billExpired'
  | 'billPaid'
  | 'payInvalid'
  | 'payTag'
  | 'payRestricted'
  | 'payLine'
  | 'payActivate'
  | 'payChanged'
  | 'movePending'
  | 'authFail'
  | 'payNoGift'
export class PaymentError extends Error {
  reason: Reason
  constructor(reason: Reason) {
    super(reason)
    this.reason = reason
  }
}
function need(ok: unknown, reason: Reason = 'payInvalid'): asserts ok {
  if (!ok) throw new PaymentError(reason)
}
const validId = (s: unknown): s is string => typeof s === 'string' && /^[A-F0-9]{64}$/.test(s)
const address = (s: unknown): s is string =>
  typeof s === 'string' &&
  isValidClassicAddress(s) &&
  ![
    'rrrrrrrrrrrrrrrrrrrrrhoLvTp',
    'rrrrrrrrrrrrrrrrrrrrBZbvji',
    'rrrrrrrrrrrrrrrrrNAMEtxvNvQ',
    'rrrrrrrrrrrrrrrrrrrn5RM1rHd',
  ].includes(s)
function validCode(s: string) {
  return (
    /^(?:[A-Za-z0-9]{3}|[A-F0-9]{40})$/.test(s) &&
    currencyName(s).toUpperCase() !== 'XRP' &&
    !/^0{40}$/.test(s)
  )
}
// Compare decimal ledger balances exactly, including scientific notation. Never round a user amount.
export function scaled(s: string) {
  const m = /^(-?)([0-9]{1,100})(?:\.([0-9]{1,110}))?(?:[eE]([+-]?\d{1,3}))?$/.exec(s)
  need(m)
  const n = 112 + Number(m[4] ?? 0) - (m[3]?.length ?? 0)
  need(n >= 0 && n <= 208)
  return BigInt(m[1] + m[2] + (m[3] ?? '')) * 10n ** BigInt(n)
}
export function amount(input: string, issued = false) {
  need(
    typeof input === 'string' &&
      input.length <= 100 &&
      /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(input) &&
      /[1-9]/.test(input)
  )
  const [units, frac = ''] = input.split('.')
  if (issued) {
    const digits = (units + frac).replace(/^0+/, '').replace(/0+$/, '')
    need(digits.length <= 16 && units.length <= 81 && frac.length <= 96 && scaled(input) >= 10n ** 31n)
    return input.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
  }
  need(frac.length <= 6 && units.length <= 12)
  const result = BigInt(units) * 1000000n + BigInt(frac.padEnd(6, '0'))
  need(result <= 100000000000000000n)
  return String(result)
}
export const spendable = (line: Line) =>
  address(line.account) &&
  validCode(line.currency) &&
  !line.freeze &&
  !line.freeze_peer &&
  scaled(line.balance) > 0n
async function info(call: Request, account: string, ledger: number) {
  need(address(account))
  const r = await call('account_info', { account, ledger_index: ledger })
  if (r === null) return null
  const d = r?.account_data
  need(
    r?.validated === true &&
      r.ledger_index === ledger &&
      d?.Account === account &&
      Number.isSafeInteger(d.Flags) &&
      d.Flags >= 0 &&
      d.Flags <= 0xffffffff
  )
  return d
}
export async function gifts(call: Request, owner: string, ledger: number, to?: string) {
  need(address(owner))
  const found = new Map<string, Gift>(),
    seen = new Set<string>()
  let marker: unknown
  do {
    const page = await call('account_objects', {
      account: owner,
      ledger_index: ledger,
      limit: 200,
      ...(marker == null ? {} : { marker }),
    })
    need(
      page?.validated === true &&
        page.ledger_index === ledger &&
        page.account === owner &&
        Array.isArray(page.account_objects) &&
        page.account_objects.length <= 400
    )
    for (const o of page.account_objects) {
      if (
        o?.LedgerEntryType !== 'NFTokenOffer' ||
        o.Flags !== 1 ||
        o.Amount !== '0' ||
        o.Owner !== owner ||
        !address(o.Destination) ||
        o.Destination === owner ||
        !validId(o.index) ||
        !validId(o.NFTokenID) ||
        (to && o.Destination !== to)
      )
        continue
      found.set(o.index, { owner, to: o.Destination, id: o.index, token: o.NFTokenID })
    }
    marker = page.marker
    if (marker != null) {
      const k = JSON.stringify(marker)
      need(!seen.has(k) && seen.size < 100 && page.account_objects.length)
      seen.add(k)
    }
  } while (marker != null)
  return [...found.values()]
}
export function canPay(p: Profile) {
  need(financialKey(p) && address(p.account))
  need(
    !p.paymentJob && !p.publicJob && !p.pending && !p.trustJob && !p.vaultJob && !p.groupQueue?.length,
    'movePending'
  )
}
export async function plan(call: Request, p: Profile, input: Intent, min: number) {
  canPay(p)
  const state = (await call('server_state')).state?.validated_ledger
  const ledger = state?.seq
  need(Number.isSafeInteger(ledger) && ledger >= min && ledger < 0xfffffff0)
  const base = drops(state.reserve_base),
    increment = drops(state.reserve_inc)
  need(base > 0n && increment > 0n)
  const d = await info(call, p.account, ledger)
  if (!d) throw new InsufficientFunds()
  need(Number.isInteger(d.Sequence) && d.Sequence > 0 && d.Sequence <= 0xffffffff && !(d.Flags & 0x100000))
  const fee = await quoteFee(call)
  const reserve = base + increment * drops(d.OwnerCount)
  const free = drops(d.Balance) - reserve
  let extra = 0n,
    principal = 0n,
    peer = '',
    label = '',
    issuer = '',
    token = '',
    activation = false
  let fields: Record<string, any>
  if (input.kind === 'pay' || input.kind === 'gift') {
    peer = input.to
    need(address(peer) && peer !== p.account)
    const dest = await info(call, peer, ledger)
    if (input.kind === 'pay') {
      need(
        typeof input.tag === 'string' &&
          (!input.tag || (/^(?:0|[1-9]\d{0,9})$/.test(input.tag) && Number(input.tag) <= 0xffffffff)),
        'payTag'
      )
      need(!((dest?.Flags ?? 0) & 0x20000) || input.tag, 'payTag')
      need(!((dest?.Flags ?? 0) & 0x1000000), 'payRestricted')
      fields = {
        TransactionType: 'Payment',
        Destination: peer,
        ...(input.tag ? { DestinationTag: Number(input.tag) } : {}),
      }
      if (!input.asset) {
        fields.Amount = amount(input.value)
        principal = BigInt(fields.Amount)
        activation = !dest
        need(!activation || principal >= base, 'payActivate')
        label = xrp(principal)
      } else {
        const { currency } = input.asset
        issuer = input.asset.issuer
        need(
          dest &&
            address(issuer) &&
            issuer !== p.account &&
            typeof currency === 'string' &&
            validCode(currency),
          'payLine'
        )
        const value = amount(input.value, true)
        const source = (await readLines(call, p.account, ledger, issuer)).find((l) => l.currency === currency)
        need(source && spendable(source) && scaled(source.balance) >= scaled(value), 'payLine')
        const issuing = await info(call, issuer, ledger)
        need(issuing && !(issuing.Flags & 0x400000), 'payLine')
        if (peer !== issuer) {
          const target = (await readLines(call, peer, ledger, issuer)).find((l) => l.currency === currency)
          need(
            target &&
              !target.freeze &&
              !target.freeze_peer &&
              scaled(target.limit) - scaled(target.balance) >= scaled(value) &&
              (!issuing.TransferRate || issuing.TransferRate === 1000000000),
            'payLine'
          )
        }
        fields.Amount = { currency, issuer, value }
        // No paths or partial payments. Cap the debit in the exact same issue.
        fields.SendMax = { currency, issuer, value }
        label = value + ' ' + currencyName(currency) + (currency.length === 40 ? ' · ' + currency : '')
      }
    } else {
      need(dest && !(dest.Flags & 0x4000000), 'payRestricted')
      token = input.token
      need(validId(token))
      const nft = (await readNFTs(call, p.account, ledger)).find((x) => x.id === token)
      need(
        nft && (parseInt(token.slice(0, 4), 16) & 8 || nft.issuer === p.account || nft.issuer === peer),
        'payRestricted'
      )
      issuer = nft.issuer
      extra = increment
      fields = {
        TransactionType: 'NFTokenCreateOffer',
        NFTokenID: token,
        Amount: '0',
        Flags: 1,
        Destination: peer,
      }
      label = 'NFT · 0 XRP'
    }
  } else {
    need(input.kind === 'accept' || input.kind === 'cancel')
    const accept = input.kind === 'accept'
    need(
      validId(input.offer) &&
        address(input.owner) &&
        (accept ? input.owner !== p.account : input.owner === p.account)
    )
    const offer = (await gifts(call, input.owner, ledger, accept ? p.account : undefined)).find(
      (x) => x.id === input.offer
    )
    need(offer, 'payNoGift')
    peer = accept ? offer.owner : offer.to
    token = offer.token
    if (accept) {
      const nft = (await readNFTs(call, peer, ledger)).find((x) => x.id === token)
      need(nft, 'payNoGift')
      issuer = nft.issuer
      extra = increment
    }
    fields = accept
      ? { TransactionType: 'NFTokenAcceptOffer', NFTokenSellOffer: offer.id }
      : { TransactionType: 'NFTokenCancelOffer', NFTokenOffers: [offer.id] }
    label = 'NFT · 0 XRP'
  }

  if ((input.kind === 'cancel' ? drops(d.Balance) : free) < principal + extra + BigInt(fee))
    throw new InsufficientFunds()
  const tx: Record<string, any> & { Sequence: number; Account: string; Fee: string } = {
    ...fields,
    Account: p.account,
    Sequence: d.Sequence as number,
    Fee: fee,
  }
  return {
    ledger,
    tx,
    kind: input.kind,
    network: realm(p),
    peer,
    label,
    token,
    issuer,
    activation,
    available: xrp(free > 0n ? free : 0n),
    extra: xrp(extra),
    minimum: xrp(base),
  }
}
export type Review = Awaited<ReturnType<typeof plan>> & { direct?: import('./invoices.ts').DirectIntent }
export function sameReview(a: Review, b: Review) {
  return (
    b.ledger >= a.ledger &&
    b.ledger <= a.ledger + 12 &&
    JSON.stringify({ ...a, ledger: 0 }) === JSON.stringify({ ...b, ledger: 0 })
  )
}
export async function receipt(
  call: Request,
  p: Profile,
  low: number,
  high: number,
  hash: (blob: string) => string,
  onRow?: (r: any) => void
) {
  const job = p.paymentJob
  need(job && validId(job.hash))
  const r = await call('tx', { transaction: job.hash, binary: false })
  if (r === null && low <= job.first && high > job.last) return 'expired' as const
  if (!r?.validated || r.ledger_index > high) return 'pending' as const
  const tx = { ...r.tx_json }
  // rippled API v2 exposes the Payment Amount as DeliverMax.
  if (tx.TransactionType === 'Payment' && tx.DeliverMax !== undefined) {
    need(tx.Amount === undefined || JSON.stringify(tx.Amount) === JSON.stringify(tx.DeliverMax))
    tx.Amount = tx.DeliverMax
    delete tx.DeliverMax
  }
  need(
    r.validated === true &&
      r.hash === job.hash &&
      Number.isSafeInteger(r.ledger_index) &&
      r.ledger_index >= job.first &&
      r.ledger_index <= job.last &&
      tx?.TransactionType === job.type &&
      tx.Account === p.account &&
      tx.Sequence === job.sequence &&
      tx.LastLedgerSequence === job.last &&
      hash(encode(tx)) === job.hash
  )
  if (r.meta?.TransactionResult === 'tesSUCCESS') {
    if (job.invoice && !proofFor(bill(p, job.invoice), r, high, hash)) throw new PaymentError('billUnknown')
    onRow?.(r)
    return 'valid' as const
  }
  if (/^tec[A-Z0-9_]+$/.test(r.meta?.TransactionResult)) return 'failed' as const
  return 'pending' as const
}
