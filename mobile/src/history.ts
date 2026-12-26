import type { Profile, Coverage } from './core.ts'
import type { Request, Active } from './transport.ts'

export type Range = { low: number; high: number }
type HistoryMode = 'latest' | 'older' | 'rebuild'
const valid = (n: unknown) => Number.isSafeInteger(n) && Number(n) > 0 && Number(n) <= 0xffffffff
const created = (r: any, account: string) =>
  r.meta?.TransactionResult === 'tesSUCCESS' &&
  Array.isArray(r.meta.AffectedNodes) &&
  r.meta.AffectedNodes.some(
    (n: any) =>
      n?.CreatedNode?.LedgerEntryType === 'AccountRoot' && n.CreatedNode.NewFields?.Account === account
  )

// Markers stay on a single node and snapshot. Only completed ledger ranges are
// durable. If a page divides a ledger, the next scan rereads that ledger.
export async function history(
  call: Request,
  p: Profile,
  available: Range,
  mode: HistoryMode,
  active: Active
) {
  const prior = mode === 'rebuild' ? undefined : p.coverage
  if (
    !valid(available.low) ||
    !valid(available.high) ||
    available.low > available.high ||
    (prior && (prior.high > available.high || prior.low > prior.high || prior.high + 1 < available.low))
  )
    throw Error('Coverage gap')
  const older = !!prior && mode === 'older'
  const forward = !!prior && !older
  const low = forward ? prior.high + 1 : available.low
  const high = older ? prior.low - 1 : available.high
  if (prior && (low > high || (older && prior.origin))) {
    return { rows: [], coverage: prior, more: false, pages: 0 }
  }
  const rows: any[] = []
  const seen = new Set<string>()
  let marker: unknown,
    edge = forward ? low : high,
    pages = 0
  do {
    if (!active()) throw Error('Stopped')
    const batch = await call('account_tx', {
      account: p.account,
      ledger_index_min: low,
      ledger_index_max: high,
      binary: false,
      forward,
      limit: 30,
      ...(marker == null ? {} : { marker }),
    })
    if (
      !active() ||
      batch?.account !== p.account ||
      batch.validated !== true ||
      !valid(batch.ledger_index_min) ||
      !valid(batch.ledger_index_max) ||
      batch.ledger_index_min > low ||
      batch.ledger_index_max < high ||
      !Array.isArray(batch.transactions) ||
      batch.transactions.length > 200 ||
      rows.length + batch.transactions.length > 600
    )
      throw Error('Incomplete history')
    // account_tx orders pages, but the rows inside one page can be unordered.
    const sorted = [...batch.transactions].sort(
      (a, b) => (forward ? 1 : -1) * (a?.ledger_index - b?.ledger_index)
    )
    for (const row of sorted) {
      const seq = row?.ledger_index
      if (
        row?.validated !== true ||
        !valid(seq) ||
        seq < low ||
        seq > high ||
        (forward ? seq < edge : seq > edge)
      )
        throw Error('Unverified ledger')
      edge = seq
      rows.push(row)
    }
    pages++
    marker = batch.marker
    if (marker == null) break
    const key = JSON.stringify(marker)
    if (!key || key.length > 1024 || seen.has(key) || !batch.transactions.length || pages >= 12)
      throw Error('Pagination stopped')
    seen.add(key)
    if (pages >= 2 && (forward ? edge > low : edge < high)) break
  } while (true)
  const more = marker != null
  const start = more && !forward ? edge + 1 : low
  const end = more && forward ? edge - 1 : high
  const origin =
    !!prior?.origin ||
    start === 1 ||
    rows.some((r) => r.ledger_index >= start && r.ledger_index <= end && created(r, p.account))
  const coverage: Coverage = {
    low: forward ? prior.low : start,
    high: older ? prior.high : end,
    origin,
    gap: !origin && (forward ? prior.low : start) <= available.low,
  }
  return { rows, coverage, more, pages }
}
