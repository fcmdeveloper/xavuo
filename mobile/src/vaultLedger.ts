import { base64, hex } from '@scure/base'
import { encode, encodeForSigning } from 'ripple-binary-codec'
import { deriveAddress, deriveKeypair, generateSeed, sign, verify } from 'ripple-keypairs'
import type { Profile, Coverage } from './core.ts'
import type { Entropy } from './envelope.ts'
import { account, hash, network, type Active, type Save } from './transport.ts'
import { history } from './history.ts'
import { integrate, pack, unpack, ref, memoLimit, type Vault } from './vault.ts'

const positive = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 0xffffffff
const feeOK = (s: unknown) => typeof s === 'string' && /^(?:[1-9][0-9]?|100)$/.test(s)
function fields(
  address: string,
  publicKey: string,
  sequence: number,
  last: number,
  fee: string,
  data: string
) {
  if (!positive(sequence) || !positive(last) || !feeOK(fee) || data.length > memoLimit * 2)
    throw Error('Limits')
  // No flags, configuration, destination, amount or arbitrary caller-provided fields.
  return {
    TransactionType: 'AccountSet',
    Account: address,
    SigningPubKey: publicKey,
    Sequence: sequence,
    LastLedgerSequence: last,
    Fee: fee,
    Memos: [{ Memo: { MemoData: data } }],
  }
}
export async function prepareNote(
  p: Profile,
  vault: string,
  record: string,
  entropy: Entropy,
  sequence: number,
  ledger: number,
  fee: string
) {
  const v = p.vaults?.find((x) => x.id === vault)
  const current = v?.records.find((r) => ref(r) === record)
  if (
    p.mainnet ||
    !p.keys ||
    p.pending ||
    p.paymentJob ||
    p.publicJob ||
    p.trustJob ||
    p.vaultJob ||
    !v ||
    !current ||
    current.hash ||
    !positive(ledger)
  )
    throw Error('Queue')
  const frame = await pack(p, v, [current], entropy)
  const seed = base64.decode(p.keys.transport)
  try {
    const pair = deriveKeypair(generateSeed({ entropy: seed, algorithm: 'ed25519' }))
    if (deriveAddress(pair.publicKey) !== p.account) throw Error('Identity')
    const tx = fields(p.account, pair.publicKey, sequence, ledger + 12, fee, hex.encode(frame).toUpperCase())
    const blob = encode({ ...tx, TxnSignature: sign(encodeForSigning(tx), pair.privateKey) })
    return { blob, hash: hash(blob), sequence, last: ledger + 12, vault, record }
  } finally {
    seed.fill(0)
  }
}
export function acceptNote(p: Profile, row: any, high: number): Vault | undefined {
  const tx = row?.tx_json,
    data = tx?.Memos?.[0]?.Memo?.MemoData
  if (
    row?.validated !== true ||
    !positive(row.ledger_index) ||
    row.ledger_index > high ||
    row.meta?.TransactionResult !== 'tesSUCCESS' ||
    tx?.Account !== p.account ||
    tx.TransactionType !== 'AccountSet' ||
    tx.Memos?.length !== 1 ||
    typeof data !== 'string' ||
    !data.startsWith('58563035') ||
    data.length > memoLimit * 2 ||
    !/^[A-F0-9]{64}$/.test(row.hash)
  )
    return
  try {
    const unsigned = fields(p.account, tx.SigningPubKey, tx.Sequence, tx.LastLedgerSequence, tx.Fee, data)
    const blob = encode({ ...unsigned, TxnSignature: tx.TxnSignature })
    if (
      tx.LastLedgerSequence < row.ledger_index ||
      encode(tx) !== blob ||
      hash(blob) !== row.hash ||
      deriveAddress(tx.SigningPubKey) !== p.account ||
      !verify(encodeForSigning(unsigned), tx.TxnSignature, tx.SigningPubKey)
    )
      return
    const v = unpack(p, hex.decode(data))
    if (v.records.length !== 1) return
    return { ...v, records: [{ ...v.records[0], hash: row.hash, ledger: row.ledger_index }] }
  } catch {
    return
  }
}

export async function publishNote(
  p: Profile,
  vault: string,
  record: string,
  entropy: Entropy,
  active: Active,
  save: Save
) {
  return network(active, async (call, seq) => {
    const info = await account(call, p.account, seq)
    if (!info) throw Error('Unfunded')
    const fee = (await call('fee')).drops?.open_ledger_fee
    const job = await prepareNote(p, vault, record, entropy, info.sequence, info.ledger, fee)
    if (!active()) throw Error('Locked')
    const next = { ...p, vaultJob: job }
    await save(next)
    if (!active()) throw Error('Locked')
    try {
      await call('submit', { tx_blob: job.blob, fail_hard: true })
    } catch {}
    return next
  })
}
export async function reconcileNote(p: Profile, active: Active, retry = false) {
  const job = p.vaultJob
  if (p.mainnet || !job || hash(job.blob) !== job.hash) throw Error('Queue')
  return network(
    active,
    async (call, seq) => {
      const info = await account(call, p.account, seq)
      if (!info) throw Error('Unfunded')
      const row = await call('tx', { transaction: job.hash, binary: false })
      if (!active()) throw Error('Locked')
      if (
        row?.validated === true &&
        row.hash === job.hash &&
        positive(row.ledger_index) &&
        row.ledger_index <= info.ledger
      ) {
        const v = acceptNote(p, row, info.ledger)
        if (v && v.id === job.vault && ref(v.records[0]) === job.record)
          return { profile: { ...integrate(p, v), vaultJob: undefined }, status: 'valid' as const }
        if (/^tec[A-Z_]+$/.test(row.meta?.TransactionResult))
          return { profile: { ...p, vaultJob: undefined }, status: 'failed' as const }
      }
      if (row === null && info.sequence === job.sequence) {
        if (info.ledger > job.last)
          return { profile: { ...p, vaultJob: undefined }, status: 'expired' as const }
        if (retry) await call('submit', { tx_blob: job.blob, fail_hard: true })
      }
      return { profile: p, status: 'pending' as const }
    },
    !retry
  )
}
// Use a separate cursor. Chat coverage must never skip vault history.
export async function recoverNotes(p: Profile, active: Active, progress: (n: number) => void = () => {}) {
  return network(
    active,
    async (call, seq, range) => {
      if (!(await account(call, p.account, seq))) throw Error('Unfunded')
      let next = p,
        coverage: Coverage | undefined
      const found = new Set<string>()
      for (let i = 0; i < 32; i++) {
        const batch = await history(call, { ...p, coverage }, range, i ? 'older' : 'rebuild', active)
        if (!active()) throw Error('Locked')
        coverage = batch.coverage
        for (const row of batch.rows) {
          const v = acceptNote(p, row, range.high)
          if (!v || found.has(row.hash)) continue
          found.add(row.hash)
          next = integrate(next, v)
          if (next.vaultJob?.hash === row.hash) next = { ...next, vaultJob: undefined }
        }
        progress(found.size)
        if (coverage.origin || coverage.gap) break
      }
      if (!active() || !coverage) throw Error('Stopped')
      return { profile: next, coverage, count: found.size }
    },
    true
  )
}
