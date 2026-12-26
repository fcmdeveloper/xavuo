import test from 'node:test'
import assert from 'node:assert/strict'
import { formatCount, walletSummary } from '../src/wallet.ts'
import type { Request } from '../src/transport.ts'

function summary(balance: bigint | null, fee: string | null = '10') {
  const call: Request = async (method, args) => {
    if (method === 'server_state')
      return { state: { validated_ledger: { seq: 100, reserve_base: 1000000, reserve_inc: 200000 } } }
    if (method === 'account_info') {
      assert.deepEqual(args, { account: 'test', ledger_index: 100 })
      if (balance === null) return null
      return {
        ledger_index: 100,
        validated: true,
        account_data: { Account: 'test', Balance: String(balance), OwnerCount: 2 },
      }
    }
    assert.equal(method, 'fee')
    if (fee === null) throw Error('Offline')
    return { drops: { open_ledger_fee: fee } }
  }
  return walletSummary(call, 'test', 100)
}

test('direct capacity counts only complete deliveries above account and owner reserves', async () => {
  const reserve = 1400000n
  const quote = await summary(reserve + 1000000n)
  assert.deepEqual(quote?.estimate, { count: 90909n, fee: '10', perMessage: 11n })
  assert.equal((await summary(0n))?.estimate?.count, 0n)
  assert.equal((await summary(reserve + 10n))?.estimate?.count, 0n)
  assert.equal((await summary(reserve + 11n))?.estimate?.count, 1n)
  assert.equal((await summary(reserve + 201n, '100'))?.estimate?.count, 1n)
  assert.equal((await summary(reserve + 202n, '100'))?.estimate?.count, 2n)
  assert.equal(await summary(null), null)
})

test('failed, invalid and over-cap quotes preserve the visible wallet without guessing', async () => {
  for (const fee of [null, '0', '1.5', '101', '']) {
    const wallet = await summary(2400000n, fee)
    assert.equal(wallet?.available, 1000000n)
    assert.equal(wallet?.estimate, undefined)
  }
})

test('large balances and grouped counts retain exact integer precision', async () => {
  const available = 99999999999999999n
  const data = await summary(1400000n + available, '1')
  assert.equal(data?.estimate?.count, 49999999999999999n)
  assert.equal(formatCount(data!.estimate!.count), '49\u202f999\u202f999\u202f999\u202f999\u202f999')
  assert.equal(formatCount(0n), '0')
  assert.equal(formatCount(90909n), '90\u202f909')
})
