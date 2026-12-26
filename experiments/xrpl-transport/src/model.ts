import { capacity } from './frames.ts'

// Fixed 30-day scenario. Demand only, without sending traffic to XRPL.
export function estimate(users: number, perDay: number, bytes: number, feeDrops: number) {
  const pieces = Math.ceil(bytes / capacity)
  if (![users, perDay, bytes, feeDrops].every(n => Number.isSafeInteger(n) && n > 0) ||
      pieces > 8 || feeDrops > 100) throw new Error('Outside lab limits')
  const daily = users * perDay * pieces
  const monthly = daily * 30
  const fees = monthly * feeDrops
  if (!Number.isSafeInteger(fees + monthly)) throw new Error('Scenario too large')
  return { users, perDay, bytes, pieces, daily, averageTps: daily / 86400,
    monthlyFeesXrp: fees / 1e6, monthlyTransferXrp: monthly / 1e6, monthlyDebitXrp: (fees + monthly) / 1e6 }
}
