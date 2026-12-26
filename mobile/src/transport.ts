import { instantPermit, reserveInstant } from './instant.ts'
import { head, nextText, recipient, type Outgoing } from './outbox.ts'
import { collapseFragments } from './fragment.ts'
import {
  type DirectIntent,
  type DirectPayment,
  directMemo,
  directPayload,
  paymentProof,
  periods,
  type InvoiceIntent,
  bill,
  recordPayments,
  reconcileInvoice,
  requireTime,
} from './invoices.ts'
import { rlusd } from './trust.ts'
import { financialKey } from './core.ts'
import { plan, sameReview, receipt, canPay, PaymentError, type Intent, type Review } from './payments.ts'
import { selected, privateMode, requireWallet, endpoints, verifiedHeight, approveSpend } from './realms.ts'
import { snapshot, quoteFee, InsufficientFunds } from './cost.ts'
import {
  locator,
  cleared,
  resolvePin,
  profileSettings,
  publicStatus,
  type Changes,
  type PublicIdentity,
} from './publicProfile.ts'
import { trackReceipts, automaticPeer, reserveRead } from './receipts.ts'
import { validPlan } from './validPlan.ts'
import { requireCollection, CollectionError } from './nfts.ts'
import type { GroupEvent } from './groups.ts'
import { checkOutgoing } from './epochs.ts'
import { authorize, groupPeer, directory, sameSpace } from './groups.ts'
import { base64, hex } from '@scure/base'
import { sha512 } from '@noble/hashes/sha2.js'
import { checkFunds } from './cost.ts'
import { decode, encode, encodeForSigning } from 'ripple-binary-codec'
import { deriveAddress, deriveKeypair, generateSeed, sign, verify } from 'ripple-keypairs'
import {
  type Profile,
  type Peer,
  type Pending,
  type Letter,
  type Invitation,
  type SocialEvent,
} from './core.ts'
import { seal, open, fingerprint, frameVersion, type Entropy } from './envelope.ts'
import {
  canAcknowledge,
  readLetter,
  encodeEvent,
  order,
  receivesRequests,
  timeline,
  samePersona,
  conversations,
} from './social.ts'
import { history, type Range } from './history.ts'

export type Active = () => boolean
export type Request = (cmd: string, params?: object) => Promise<any>
const uint = (x: unknown): x is number => Number.isSafeInteger(x) && Number(x) > 0 && Number(x) <= 0xffffffff
export const hash = (blob: string) =>
  hex.encode(sha512(hex.decode('54584e00' + blob)).subarray(0, 32)).toUpperCase()
const check = (active: Active) => {
  if (!active()) throw Error('Locked')
}

const permitted = new WeakMap<Request, string>()
function connect(endpoint: string, active: Active) {
  const expected = selected()
  if (!endpoints(expected).some((x) => x === endpoint)) throw Error('Endpoint')
  const ws = new WebSocket(endpoint)
  let id = 0
  let fail = () => {}
  ws.onclose = ws.onerror = () => fail()
  const call: Request = (command, params = {}) =>
    new Promise((resolve, reject) => {
      check(active)
      if (selected() !== expected) throw Error('Network changed')
      if (expected === 'Mainnet') {
        if (command === 'submit') {
          const blob = permitted.get(call)
          permitted.delete(call)
          if (!privateMode || !blob || blob !== (params as { tx_blob?: string }).tx_blob)
            throw Error('Mainnet disabled')
        } else if (
          ![
            'server_info',
            'ledger',
            'server_state',
            'account_info',
            'account_tx',
            'tx',
            'account_nfts',
            'account_lines',
            'account_objects',
            'fee',
          ].includes(command)
        )
          throw Error('Unsupported command')
      }
      const current = ++id
      const timer = setTimeout(() => fail(), 12000)
      fail = () => {
        clearTimeout(timer)
        reject(Error('Network'))
      }
      const send = () => {
        if (!active() || selected() !== expected) return fail()
        ws.send(JSON.stringify({ ...params, command, id: current, api_version: 2 }))
      }
      ws.onmessage = (e) => {
        try {
          check(active)
          if (selected() !== expected) throw Error()
          if (typeof e.data !== 'string' || e.data.length > 2_000_000) throw Error()
          const data = JSON.parse(e.data)
          if (data.id !== current || data.type !== 'response') return
          clearTimeout(timer)
          if (data.status !== 'success') {
            if (command === 'account_info' && data.error === 'actNotFound') return resolve(null)
            if (command === 'tx' && data.error === 'txnNotFound') return resolve(null)
            return fail()
          }
          if (current !== 1) return resolve(data.result)
          const high = verifiedHeight(e.data, expected)
          const ranges: string[] = data.result.info.complete_ledgers.split(',')
          for (const range of ranges) {
            if (!/^\d+(-\d+)?$/.test(range)) continue
            const [low, end = low] = range.split('-').map(Number)
            if (uint(low) && uint(end) && low <= high && end >= high) return resolve({ low, high })
          }
          fail()
        } catch {
          fail()
        }
      }
      if (current === 1) ws.onopen = send
      else if (ws.readyState === 1) send()
      else fail()
    })
  return { call, close: () => ws.close() }
}

// Fail over only before starting the operation. Never repeat a write implicitly.
export async function network<T>(
  active: Active,
  task: (call: Request, seq: number, range: Range, endpoint: string) => Promise<T>,
  readOnly = false,
  pinned?: string
) {
  const expected = selected()
  for (const endpoint of endpoints(expected)) {
    if (selected() !== expected) throw Error('Network changed')
    if (pinned && endpoint !== pinned) continue
    check(active)
    const socket = connect(endpoint, active)
    let verified = false
    try {
      const range: Range = await socket.call('server_info')
      verified = true
      return await task(socket.call, range.high, range, endpoint)
    } catch (error) {
      if (verified && !readOnly) throw error
    } finally {
      socket.close()
    }
  }
  throw Error('No XRPL node')
}

export async function account(call: Request, address: string, min: number) {
  const r = await call('account_info', { account: address, ledger_index: 'validated' })
  if (r === null) return null
  if (
    r.validated !== true ||
    !uint(r.ledger_index) ||
    r.ledger_index < min ||
    r.account_data?.Account !== address ||
    !uint(r.account_data.Sequence)
  )
    throw Error('Account')
  return { sequence: r.account_data.Sequence as number, ledger: r.ledger_index as number }
}
export function funded(address: string, active: Active) {
  if (selected() !== 'Testnet') throw Error('Testnet only')
  return network(active, async (call, seq) => !!(await account(call, address, seq)))
}
// Only after explicit confirmation. No generated wallet, seed or key returned to the UI.
export async function fund(address: string, active: Active) {
  if (selected() !== 'Testnet') throw Error('Testnet only')
  if (await funded(address, active)) return
  check(active)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  try {
    const options = {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ destination: address }),
      redirect: 'error' as const,
      signal: controller.signal,
    }
    const res = await fetch('https://faucet.altnet.rippletest.net/accounts', options)
    if (!res.ok) throw Error('Faucet')
    await (res as { body?: { cancel?: () => Promise<void> } }).body?.cancel?.()
  } finally {
    clearTimeout(timer)
  }
}
// Check again immediately before signing or retrying. Leaving and revoking
// access must remain possible even after a token has been transferred.
async function approveGroup(p: Profile, to: string, text: GroupEvent, seq: number, call?: Request) {
  authorize(p, to, text)
  if (text.action === 'remove' || text.action === 'decline' || text.action === 'leave') return
  const space = directory(p).spaces.find((s) => sameSpace(s, text))
  if (!space) throw Error('Space')
  if (text.action === 'post') checkOutgoing(p, space, text)
  if (space.gate) {
    if (!call) throw new CollectionError()
    const accounts = [p.account, to]
    if (text.action === 'roster') accounts.push(...text.members.map((m) => m.card.account))
    try {
      await requireCollection(call, seq, space.gate, accounts)
    } catch {
      throw new CollectionError()
    }
  }
}
export async function canResubmitGroup(p: Profile, call: Request, ledger: number) {
  const q = p.pending
  if (!q || q.event?.kind !== 'space') return false
  try {
    if (
      p.groupQueue?.length &&
      (p.groupQueue[0].hash !== q.hash || !validPlan({ ...p, pending: undefined }, p.groupQueue))
    )
      return false
    if (
      !p.groupQueue?.length &&
      ['order', 'individual', 'roster', 'details'].includes(q.event.action) &&
      !validPlan({ ...p, pending: undefined }, [{ to: q.to, event: q.event }])
    )
      return false
    await approveGroup(p, q.to, q.event, ledger, call)
    return true
  } catch {
    return false
  }
}
// Only the automatic reader below can request this narrow exception to the
// normal per-operation confirmation. Manual receipts use the ordinary path.
const automaticRead = Symbol('automaticRead')
const instant = Symbol('instant')
type SendMode = typeof automaticRead | { kind: typeof instant; id: string; permit: string }
function checkInstant(p: Profile, peer: Peer, text: string | SocialEvent, mode: Exclude<SendMode, symbol>) {
  const first = head(p, peer.card.account)
  if (
    mode.kind !== instant ||
    !first ||
    first.kind !== 'direct' ||
    first.id !== mode.id ||
    !mode.permit ||
    first.permit !== mode.permit ||
    instantPermit(p)?.id !== mode.permit ||
    recipient(p, first) !== peer ||
    (typeof text !== 'string' && text.kind !== 'fragment') ||
    JSON.stringify(nextText(p, first)) !== JSON.stringify(text)
  )
    throw Error('Unauthorized message')
}
export async function sendQueued(p: Profile, item: Outgoing, entropy: Entropy, active: Active, save: Save) {
  const first = head(p, item.scope)
  if (!first || first.kind !== 'direct' || first.id !== item.id) throw Error('Stale queued text')
  const text = nextText(p, first)
  if (!text) throw Error('Already sent')
  const mode: SendMode | undefined =
    first.permit && first.permit === instantPermit(p)?.id
      ? { kind: instant, permit: first.permit, id: first.id }
      : undefined
  return send(p, recipient(p, first), text, entropy, active, save, mode)
}
export async function prepare(
  p: Profile,
  peer: Peer,
  text: string | SocialEvent,
  entropy: Entropy,
  sequence: number,
  seq: number,
  fee: string,
  call?: Request,
  active: Active = () => false,
  mode?: SendMode
): Promise<Pending> {
  requireWallet(p)
  if (
    !p.keys ||
    p.pending ||
    p.paymentJob ||
    p.publicJob ||
    p.trustJob ||
    p.vaultJob ||
    p.blocked?.includes(peer.card.account) ||
    !(typeof text !== 'string' && text.kind === 'space'
      ? groupPeer(p, peer.card.account, text)?.pin === peer.pin
      : p.peers?.some((x) => x.pin === peer.pin)) ||
    !uint(sequence) ||
    !uint(seq) ||
    !uint(seq + 12) ||
    typeof fee !== 'string' ||
    !/^(?:[1-9][0-9]?|100)$/.test(fee)
  )
    throw Error('Limits')
  if (
    typeof text !== 'string' &&
    text.kind === 'edit' &&
    !timeline(p.letters ?? []).some(
      (x) => x.from === p.account && x.to === peer.card.account && !x.event && x.hash === text.previous
    )
  )
    throw Error('Stale revision')
  if (
    typeof text !== 'string' &&
    text.kind === 'read' &&
    (!canAcknowledge(p, text.message, peer.card.account) || p.groupQueue?.length)
  )
    throw Error('Invalid receipt')
  if (typeof text !== 'string' && text.kind === 'invoice') {
    if (p.mainnet || peer.card.mainnet || selected() !== 'Testnet') throw Error('Testnet only')
    if (!(periods as readonly number[]).includes(text.ttl)) throw Error('Invalid duration')
  }
  if (typeof text !== 'string' && text.kind === 'profile') {
    const last = conversations(p).find((x) => x.address === peer.card.account)?.published
    if (samePersona(text.value, last)) throw Error('Profile already validated')
  }
  if (typeof text !== 'string' && text.kind === 'space') {
    await approveGroup(p, peer.card.account, text, seq, call)
  }
  if (p.mainnet) {
    if (!call || (typeof text !== 'string' && (text.kind === 'space' || text.kind === 'invoice')))
      throw Error('Direct messages only')
    if (mode === automaticRead) {
      check(active)
      if (
        !privateMode ||
        typeof text === 'string' ||
        text.kind !== 'read' ||
        automaticPeer(p, text.message) !== peer
      )
        throw Error('Unauthorized receipt')
    } else if (mode) {
      check(active)
      checkInstant(p, peer, text, mode)
    } else
      await approveSpend(
        p,
        {
          account: p.account,
          destination: peer.card.account,
          text: typeof text === 'string' ? text : text.kind === 'fragment' ? text.text : undefined,
          ...(typeof text !== 'string' && text.kind === 'fragment'
            ? { part: [text.index + 1, text.total] as [number, number] }
            : {}),
          fee,
          kind: typeof text === 'string' || text.kind === 'fragment' ? 'text' : text.kind,
        },
        active
      )
  }
  const content = typeof text === 'string' ? { text } : { event: text }
  const { frame, id } =
    typeof text === 'string'
      ? await seal(p, peer, text, entropy)
      : await seal(p, peer, encodeEvent(text), entropy, 'XV04')
  requireWallet(p)
  if (p.mainnet) check(active)
  const transport = base64.decode(p.keys.transport)
  try {
    const pair = deriveKeypair(generateSeed({ entropy: transport, algorithm: 'ed25519' }))
    if (deriveAddress(pair.publicKey) !== p.account) throw Error()
    const tx = {
      TransactionType: 'Payment',
      Account: p.account,
      Destination: peer.card.account,
      Amount: '1',
      Fee: fee,
      Sequence: sequence,
      LastLedgerSequence: seq + 12,
      SigningPubKey: pair.publicKey,
      Memos: [{ Memo: { MemoData: hex.encode(frame).toUpperCase() } }],
    }
    const blob = encode({ ...tx, TxnSignature: sign(encodeForSigning(tx), pair.privateKey) })
    return { blob, hash: hash(blob), id, sequence, last: seq + 12, to: peer.card.account, ...content }
  } finally {
    transport.fill(0)
  }
}
export type Save = (profile: Profile, claim?: string) => Promise<void>
export async function sendAutomaticRead(
  p: Profile,
  hash: string,
  entropy: Entropy,
  active: Active,
  save: Save
) {
  requireWallet(p)
  const peer = automaticPeer(p, hash)
  if (!peer) throw Error('Ineligible receipt')
  return send(p, peer, { kind: 'read', message: hash }, entropy, active, save, automaticRead)
}

export async function send(
  p: Profile,
  peer: Peer,
  text: string | SocialEvent,
  entropy: Entropy,
  active: Active,
  save: Save,
  mode?: SendMode
) {
  requireWallet(p)
  return network(active, async (call, seq) => {
    if (!(await account(call, peer.card.account, seq))) throw Error('Unfunded')
    const remaining = typeof text !== 'string' && text.kind === 'fragment' ? text.total - text.index : 1
    const self = await checkFunds(call, p.account, seq, remaining)
    const fee = self.fee
    check(active)
    let instantUsage: Profile['instantUsage']
    if (mode && mode !== automaticRead && p.mainnet) {
      checkInstant(p, peer, text, mode)
      const result = await call('ledger', { ledger_index: self.ledger, transactions: false, expand: false })
      instantUsage = reserveInstant(p, mode.permit, remaining, result, self.ledger)
    }
    let usage: Profile['realReadUsage']
    if (mode === automaticRead && p.mainnet) {
      const result = await call('ledger', { ledger_index: self.ledger, transactions: false, expand: false })
      usage = reserveRead(p, result, self.ledger)
    }
    const pending = await prepare(p, peer, text, entropy, self.sequence, self.ledger, fee, call, active, mode)
    check(active)
    const next = { ...p, pending, trouble: p.trouble?.to === pending.to ? undefined : p.trouble }
    if (instantUsage) next.instantUsage = instantUsage
    if (usage) next.realReadUsage = usage
    if (pending.event?.kind === 'read') {
      const message = pending.event.message
      next.readCandidates = p.readCandidates?.filter((hash) => hash !== message)
    }
    await save(next)
    check(active)
    // A timeout is indeterminate. The persisted signed bytes are the sole retry candidate.
    try {
      requireWallet(p)
      if (p.mainnet) permitted.set(call, pending.blob)
      await call('submit', { tx_blob: pending.blob, fail_hard: true })
    } catch {}
    return next
  })
}

// A direct receipt is the validated payment itself. Its encrypted note cannot
// be substituted for an ordinary message, a payment request or another sequence.
function inspectDirect(p: Profile, r: any, upper: number): Letter | undefined {
  const tx = r.tx_json
  const from = tx.Account,
    to = tx.Destination
  const data = tx.Memos[0].Memo.MemoData
  const peer = p.peers?.find((v) => v.card.account === (from === p.account ? to : from))
  if (
    p.mainnet ||
    !peer ||
    peer.card.mainnet ||
    p.blocked?.includes(from) ||
    from === to ||
    (from !== p.account && to !== p.account) ||
    !uint(tx.Sequence) ||
    !Array.isArray(tx.Memos) ||
    tx.Memos.length !== 1 ||
    typeof data !== 'string' ||
    data.length > 2038 ||
    r.validated !== true ||
    r.meta?.TransactionResult !== 'tesSUCCESS' ||
    tx.TransactionType !== 'Payment'
  )
    return
  try {
    const { id, text, structured } = open(p, peer, from, to, hex.decode(data))
    if (!structured) return
    const [, unit, value, note] = JSON.parse(text)
    const event: DirectPayment = { kind: 'payment', unit, value, note }
    if (directPayload(event, tx.Sequence) !== text) return
    const proof = paymentProof(event, from, to, r, upper, hash)
    if (!proof) return
    return {
      ...proof,
      id,
      from,
      to,
      event,
      text: '',
      sequence: tx.Sequence,
      index:
        Number.isSafeInteger(r.meta.TransactionIndex) && r.meta.TransactionIndex >= 0
          ? r.meta.TransactionIndex
          : undefined,
    }
  } catch {
    return
  }
}
function inspect(p: Profile, r: any, upper: number): Letter | Invitation | undefined {
  const tx = r?.tx_json,
    data = tx?.Memos?.[0]?.Memo?.MemoData
  if (tx?.Memos?.[0]?.Memo?.MemoType === directMemo) return inspectDirect(p, r, upper)
  if (
    r?.validated !== true ||
    !uint(r.ledger_index) ||
    r.ledger_index > upper ||
    r.meta?.TransactionResult !== 'tesSUCCESS' ||
    r.meta.delivered_amount !== '1' ||
    tx?.TransactionType !== 'Payment' ||
    (tx.DeliverMax ?? tx.Amount) !== '1' ||
    !uint(tx.Sequence) ||
    tx.Memos?.length !== 1 ||
    typeof data !== 'string' ||
    data.length > 2038 ||
    !data.startsWith('01') ||
    !/^[A-F0-9]{64}$/.test(r.hash)
  )
    return
  const from = tx.Account,
    to = tx.Destination
  if (p.blocked?.includes(from)) return
  if ((from !== p.account && to !== p.account) || from === to) return
  const address = from === p.account ? to : from
  const verified = p.peers?.find((v) => v.card.account === address)
  // Reconstruct the member list at the time of each historical payment.
  const context =
    !verified && data.slice(102, 110) === '58563034'
      ? {
          ...p,
          letters: p.letters?.filter(
            (l) =>
              l.ledger < r.ledger_index ||
              (l.ledger === r.ledger_index && (l.index ?? 0) < (r.meta.TransactionIndex ?? 0))
          ),
        }
      : p
  const peer = verified ?? (context !== p ? groupPeer(context, address) : undefined)
  if (!peer && (to !== p.account || !receivesRequests(p) || tx.Sequence <= (p.ignored?.[from] ?? 0))) return
  try {
    const { DeliverMax, ...fields } = tx
    if (hash(encode({ ...fields, Amount: DeliverMax ?? tx.Amount })) !== r.hash) return

    const index =
      Number.isSafeInteger(r.meta.TransactionIndex) && r.meta.TransactionIndex >= 0
        ? r.meta.TransactionIndex
        : undefined
    const date = uint(tx.date) ? tx.date : undefined
    const origin = { from, ledger: r.ledger_index, sequence: tx.Sequence, hash: r.hash, index, date }
    const frame = hex.decode(data)
    const content = peer ? readLetter(p, peer, from, to, frame) : undefined
    if (p.mainnet && content?.event?.kind === 'space') return
    if (peer && !verified) {
      const e = content?.event
      if (
        e?.kind !== 'space' ||
        (e.action !== 'post' && e.action !== 'order') ||
        groupPeer(context, address, e)?.pin !== peer.pin
      )
        return
    }
    if (!peer || content?.event?.kind === 'space') {
      // Membership references the transaction hash. Verify the transport signature as well.
      if (!peer) frameVersion(frame)
      const { TxnSignature, ...unsigned } = fields
      if (
        deriveAddress(tx.SigningPubKey) !== from ||
        !verify(
          encodeForSigning({ ...unsigned, Amount: DeliverMax ?? tx.Amount }),
          TxnSignature,
          tx.SigningPubKey
        )
      )
        return
    }
    if (!content) return { ...origin, frame: data }
    return {
      ...content,
      ...origin,
      to,
      ...(from === p.account && typeof tx.Fee === 'string' && /^[0-9]{1,17}$/.test(tx.Fee)
        ? { fee: tx.Fee }
        : {}),
    }
  } catch {
    return
  }
}
export function accept(p: Profile, r: any, upper: number) {
  const result = inspect(p, r, upper)
  return result && 'id' in result ? result : undefined
}
export function merge(p: Profile, rows: any[], upper: number) {
  const letters = [...(p.letters ?? [])]
  let newParts = false
  const unread = new Set(p.unread)
  const candidates = new Set(p.groupUnread)
  let rosterChanged = false
  let pending = p.pending,
    requests = p.requests
  // Process the owner's signed directory before peer-only deliveries in the same scan.
  const paired = new Set(p.peers?.map((peer) => peer.card.account))
  const direct = (r: any) =>
    paired.has(r?.tx_json?.Account === p.account ? r.tx_json.Destination : r?.tx_json?.Account)
  const sorted = [...rows].sort((a, b) => Number(direct(b)) - Number(direct(a)))
  let context = p
  for (const row of sorted) {
    if (rosterChanged && !direct(row)) {
      context = { ...p, letters: [...letters].sort(order) }
      rosterChanged = false
    }
    const letter = inspect(context, row, upper)
    if (!letter) continue
    if ('frame' in letter) {
      const current = requests ?? []
      const previous = current.find((x) => x.from === letter.from)
      if (previous && previous.sequence >= letter.sequence) continue
      if (!previous && current.length >= 32) continue
      requests = [letter, ...current.filter((x) => x !== previous)].sort((a, b) => b.ledger - a.ledger)
      continue
    }
    if (letter.event?.kind === 'space' && requests?.some((x) => x.hash === letter.hash))
      requests = requests.filter((x) => x.hash !== letter.hash)
    if (pending?.hash === letter.hash && pending.id === letter.id) pending = undefined
    const prior = letters.findIndex(
      (x) => x.hash === letter.hash || (x.from === letter.from && x.id === letter.id)
    )
    if (prior >= 0) {
      // Recover fee data missing from pre-upgrade profiles only for the exact transaction.
      const original = letters[prior]
      if (original.hash === letter.hash && original.fee === undefined && letter.fee !== undefined)
        letters[prior] = { ...original, fee: letter.fee }
    } else {
      letters.push(letter)
      if (letter.event?.kind === 'fragment' && letter.to === p.account) newParts = true
      if (letter.event?.kind === 'space') {
        if (letter.event.action === 'roster') rosterChanged = true
        if (
          letter.event.action === 'post' &&
          letter.event.ballot?.[0] !== 'vote' &&
          letter.to === p.account &&
          p.coverage &&
          letter.ledger > p.coverage.high
        )
          candidates.add(letter.hash)
      }
      // The first scan establishes a baseline. Backfills and replay never notify.
      if (
        p.coverage &&
        letter.ledger > p.coverage.high &&
        letter.to === p.account &&
        (!letter.event || letter.event.kind === 'invoice' || letter.event.kind === 'payment') &&
        !p.hiddenPeers?.includes(letter.from)
      )
        unread.add(letter.hash)
    }
  }
  letters.sort(order)
  if (newParts && p.coverage) {
    const prior = new Set(
      collapseFragments(p.letters ?? [])
        .filter((l) => l.parts && !l.event)
        .map((l) => l.hash)
    )
    for (const l of collapseFragments(letters)) {
      if (
        l.parts &&
        !l.event &&
        l.to === p.account &&
        l.ledger > p.coverage.high &&
        !prior.has(l.hash) &&
        !p.hiddenPeers?.includes(l.from) &&
        !p.hiddenMessages?.includes([l.from, l.to, l.parts.batch].join('.'))
      )
        unread.add(l.hash)
    }
  }
  const next: Profile = { ...p, pending, letters, requests, ...(unread.size ? { unread: [...unread] } : {}) }
  if (candidates.size) {
    const { posts, memberships } = directory(next)
    const accepted = new Set(
      posts
        .filter(
          (post) =>
            post.author !== p.account &&
            !p.blocked?.includes(post.author) &&
            !p.blocked?.includes(post.owner) &&
            memberships.some(
              (l) => sameSpace(l.space, post) && l.member === post.member && l.status === 'active'
            )
        )
        .map((post) => post.hash)
    )
    next.groupUnread = [...candidates].filter((h) => accepted.has(h))
  }
  const recorded = recordPayments(next, rows, upper, hash)
  if (recorded.settled !== next.settled) next.settled = recorded.settled
  const job = next.paymentJob
  if (
    job?.directTo &&
    letters.some(
      (l) =>
        l.hash === job.hash && l.event?.kind === 'payment' && l.from === p.account && l.to === job.directTo
    )
  )
    next.paymentJob = undefined
  if (job?.invoice && next.settled?.[job.invoice]?.hash === job.hash) {
    next.paymentJob = undefined
    if (next.failedInvoice === job.invoice) next.failedInvoice = undefined
  }
  if (next.groupQueue?.length) {
    if (!next.pending && !directory(next).spaces.some((s) => sameSpace(s, next.groupQueue![0].event))) {
      delete next.groupQueue
      return next
    }
    const confirmed = new Set(letters.filter((l) => l.from === p.account).map((l) => l.hash))
    next.groupQueue = next.groupQueue.filter((d) => !d.hash || !confirmed.has(d.hash))
    if (!next.groupQueue.length) delete next.groupQueue
  }
  return next
}

export async function sync(
  p: Profile,
  active: Active,
  retry = false,
  mode: 'latest' | 'older' | 'rebuild' = 'latest'
) {
  requireWallet(p)
  if (p.mainnet && retry) throw Error('No Mainnet resubmission')
  return network(
    active,
    async (call, seq, range) => {
      const info = await account(call, p.account, seq)
      if (!info) throw Error('Unfunded')
      const upper = info.ledger
      const batch = await history(call, p, range, mode, active)
      check(active)
      let next: Profile = { ...merge(p, batch.rows, seq), coverage: batch.coverage }
      const queued = next.pending
      let outcome: 'gHeld' | 'pending' | 'expired' | 'failed' | 'synced' = queued ? 'pending' : 'synced'
      if (next.publicJob) {
        const status = await publicStatus(call, next, seq, range.low)
        if (status !== 'pending') next = { ...next, publicJob: undefined }
        if (!queued) outcome = status
      }
      if (queued) {
        if (hash(queued.blob) !== queued.hash) throw Error()
        const record = await call('tx', { transaction: queued.hash, binary: false })
        if (record?.validated === true && record.hash === queued.hash && uint(record.ledger_index)) {
          if (record.meta?.TransactionResult === 'tesSUCCESS') {
            next = merge(next, [record], record.ledger_index)
            if (!next.pending) outcome = 'synced'
          } else if (/^tec[A-Z_]+$/.test(record.meta?.TransactionResult)) {
            next = { ...next, pending: undefined }
            outcome = 'failed'
          }
        } else if (record === null && info.sequence === queued.sequence) {
          if (upper > queued.last) {
            next = { ...next, pending: undefined }
            outcome = 'expired'
          } else if (retry) {
            check(active)
            if (
              queued.event?.kind === 'space' &&
              (mode !== 'latest' ||
                batch.more ||
                batch.coverage.high !== seq ||
                !(await canResubmitGroup(next, call, upper)))
            )
              outcome = 'gHeld'
            else {
              await checkFunds(call, p.account, upper, 1, String(decode(queued.blob).Fee))
              check(active)
              await call('submit', { tx_blob: queued.blob, fail_hard: true })
            }
          }
        }
      }
      if (queued && (outcome === 'failed' || outcome === 'expired')) {
        const { to, id, text, event, hash } = queued
        next = { ...next, trouble: { to, id, text, event, hash, state: outcome } }
      }
      check(active)
      if (mode === 'latest') next = trackReceipts(p, next)
      return { profile: next, outcome, more: batch.more, pages: batch.pages }
    },
    !retry
  )
}

// This path can only publish the two public text fields and/or WalletLocator.
// The confirmation and the signed bytes are both built from the same normalized values.
export async function publishIdentity(
  p: Profile,
  prior: PublicIdentity,
  input: Changes,
  active: Active,
  save: Save
) {
  requireWallet(p)
  if (
    !p.keys ||
    p.paymentJob ||
    p.publicJob ||
    p.pending ||
    p.vaultJob ||
    p.trustJob ||
    p.groupQueue?.length ||
    (p.mainnet && !privateMode)
  )
    throw Error('Unavailable')
  const keys = p.keys
  const change: Changes = {
    ...(input.fields ? { fields: { name: input.fields.name, bio: input.fields.bio } } : {}),
    ...(input.locator !== undefined ? { locator: locator(input.locator) } : {}),
  }
  const settings = profileSettings(change)
  const previous = prior.locator,
    sequence = prior.sequence
  const expected = selected()
  const verifySnapshot = async (call: Request, seq: number, fee: string) => {
    const wallet = await snapshot(call, p.account, seq)
    if (!wallet || wallet.available < BigInt(fee)) throw new InsufficientFunds()
    if (locator(wallet.locator) !== previous || !uint(sequence) || wallet.sequence !== sequence)
      throw Error('Changed')
    if (
      change.locator &&
      change.locator !== cleared &&
      !(await resolvePin(call, wallet.ledger, p.account, change.locator, expected))
    )
      throw Error('Ownership')
    return wallet.ledger
  }
  const fee = await network(
    active,
    async (call, seq) => {
      const fee = await quoteFee(call)
      await verifySnapshot(call, seq, fee)
      return fee
    },
    true
  )
  check(active)
  await approveSpend(p, { account: p.account, kind: 'public', previous, change, fee }, active)
  return network(active, async (call, seq) => {
    const ledger = await verifySnapshot(call, seq, fee)
    requireWallet(p)
    check(active)
    const transport = base64.decode(keys.transport)
    let blob: string
    try {
      const pair = deriveKeypair(generateSeed({ entropy: transport, algorithm: 'ed25519' }))
      if (deriveAddress(pair.publicKey) !== p.account) throw Error('Wrong signer')
      const tx = {
        TransactionType: 'AccountSet',
        Account: p.account,
        Fee: fee,
        Sequence: sequence,
        LastLedgerSequence: ledger + 12,
        SigningPubKey: pair.publicKey,
        ...settings,
      }
      blob = encode({ ...tx, TxnSignature: sign(encodeForSigning(tx), pair.privateKey) })
    } finally {
      transport.fill(0)
    }
    const next = { ...p, publicJob: { hash: hash(blob), last: ledger + 12, sequence } }
    await save(next)
    requireWallet(p)
    check(active)
    if (p.mainnet) permitted.set(call, blob)
    try {
      await call('submit', { tx_blob: blob, fail_hard: true })
    } catch {}
    return next
  })
}

type PayInput = Intent | InvoiceIntent | DirectIntent

function paymentPeer(p: Profile, input: DirectIntent) {
  const peer = p.peers?.find((v) => v.card.account === input.to)
  if (
    p.mainnet ||
    selected() !== 'Testnet' ||
    !p.keys ||
    !peer ||
    peer.card.mainnet ||
    p.blocked?.includes(input.to) ||
    input.to === p.account ||
    peer.pin !== input.pin ||
    fingerprint(peer.card) !== input.pin
  )
    throw new PaymentError('payInvalid')
  return peer
}
export async function checkInvoice(p: Profile, ref: string, active: Active, save: Save) {
  requireWallet(p)
  bill(p, ref)
  if (selected() !== 'Testnet') throw new PaymentError('payInvalid')
  const next = await network(active, (call, seq) => reconcileInvoice(call, p, ref, seq, hash, accept))
  check(active)
  requireWallet(p)
  if (next.settled !== p.settled) await save(next)
}
export async function paymentPlan(call: Request, p: Profile, input: PayInput, seq: number) {
  if (input.kind === 'payment') {
    paymentPeer(p, input)
    const { to, pin, unit, value, note } = input
    const q = await plan(
      call,
      p,
      { kind: 'pay', to, tag: '', value, ...(unit === 'RLUSD' ? { asset: rlusd } : {}) },
      seq
    )
    if (q.activation) throw new PaymentError('payInvalid')
    directPayload(input, q.tx.Sequence)
    return { ...q, direct: { kind: 'payment' as const, to, pin, unit, value, note } }
  }
  if (input.kind !== 'invoice') return plan(call, p, input, seq)
  const x = bill(p, input.ref)
  if (
    selected() !== 'Testnet' ||
    !p.keys ||
    x.to !== p.account ||
    p.blocked?.includes(x.from) ||
    !p.peers?.some((peer) => peer.card.account === x.from && !peer.card.mainnet)
  )
    throw new PaymentError('payInvalid')
  if (p.settled?.[x.hash]) throw new PaymentError('billPaid')
  const q = await plan(
    call,
    p,
    {
      kind: 'pay',
      to: x.from,
      tag: '',
      value: x.event.value,
      ...(x.event.unit === 'RLUSD' ? { asset: rlusd } : {}),
    },
    seq
  )
  if (q.activation) throw new PaymentError('payInvalid')
  const checked = await reconcileInvoice(call, p, x.hash, q.ledger, hash, accept)
  if (checked.settled?.[x.hash]) throw new PaymentError('billPaid')
  await requireTime(call, x, q.ledger)
  q.tx.InvoiceID = x.hash
  return q
}
export async function reviewPayment(p: Profile, input: PayInput, active: Active) {
  requireWallet(p)
  if (p.mainnet && !privateMode) throw Error('Disabled')
  return network(active, (call, seq) => paymentPlan(call, p, input, seq))
}

// A successful prompt authorizes exactly this immutable preview for this active wallet.
// The second query can only reproduce it or abort. No generic signing / submit API.
export async function submitPayment(
  p: Profile,
  input: PayInput,
  review: Review,
  active: Active,
  authenticate: () => Promise<boolean>,
  save: Save,
  entropy?: Entropy
) {
  requireWallet(p)
  canPay(p)
  check(active)
  if ((p.mainnet && !privateMode) || review.tx.Account !== p.account || review.network !== selected())
    throw Error('Disabled')
  const expected: Review = JSON.parse(JSON.stringify(review))
  const intent: PayInput = JSON.parse(JSON.stringify(input))
  if (!(await authenticate())) throw new PaymentError('authFail')
  const limit = Date.now() + 30000
  requireWallet(p)
  check(active)
  return network(active, async (call, seq) => {
    const fresh = await paymentPlan(call, p, intent, seq)
    requireWallet(p)
    check(active)
    if (!sameReview(expected, fresh) || Date.now() > limit) throw new PaymentError('payChanged')
    if (intent.kind === 'payment') {
      if (!entropy) throw new PaymentError('payInvalid')
      const peer = paymentPeer(p, intent)
      const { frame } = await seal(p, peer, directPayload(intent, fresh.tx.Sequence), entropy, 'XV04')
      fresh.tx.Memos = [{ Memo: { MemoType: directMemo, MemoData: hex.encode(frame).toUpperCase() } }]
      requireWallet(p)
      check(active)
      if (Date.now() > limit) throw new PaymentError('payChanged')
    }
    const transport = base64.decode(financialKey(p)!)
    const last = fresh.ledger + 12
    let blob: string
    try {
      const pair = deriveKeypair(generateSeed({ entropy: transport, algorithm: 'ed25519' }))
      if (deriveAddress(pair.publicKey) !== p.account) throw Error('Signer')
      const data = { ...fresh.tx, SigningPubKey: pair.publicKey, LastLedgerSequence: last }
      const payload = encodeForSigning(data)
      const signature = sign(payload, pair.privateKey)
      if (!verify(payload, signature, pair.publicKey)) throw Error('Signature')
      blob = encode({ ...data, TxnSignature: signature })
    } finally {
      transport.fill(0)
    }
    const job = {
      hash: hash(blob),
      sequence: fresh.tx.Sequence,
      first: fresh.ledger,
      ...(intent.kind === 'invoice' ? { invoice: intent.ref } : {}),
      ...(intent.kind === 'payment' ? { directTo: intent.to } : {}),
      last,
      type: String(fresh.tx.TransactionType),
    }
    await save({ ...p, paymentJob: job })
    requireWallet(p)
    check(active)
    if (p.mainnet) permitted.set(call, blob)
    try {
      await call('submit', { tx_blob: blob, fail_hard: true })
    } catch {}
    return job
  })
}
export async function checkPayment(p: Profile, active: Active, save: Save) {
  requireWallet(p)
  let next = p
  const result = await network(
    active,
    (call, n, range) =>
      receipt(call, p, range.low, n, hash, (row) => {
        if (p.paymentJob?.directTo) {
          if (inspectDirect(p, row, n)?.to !== p.paymentJob.directTo) throw new PaymentError('billUnknown')
          next = merge(p, [row], n)
        }
        if (p.paymentJob?.invoice) next = recordPayments(p, [row], n, hash)
      }),
    true
  )
  check(active)
  requireWallet(p)
  if (result !== 'pending') {
    const ref = p.paymentJob?.invoice
    await save({
      ...next,
      paymentJob: undefined,
      ...(ref ? { failedInvoice: result === 'valid' ? undefined : ref } : {}),
    })
  }
  return result
}
