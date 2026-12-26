import test from 'node:test'
import assert from 'node:assert/strict'
import { decode } from 'ripple-binary-codec'
import { merge, prepare, type send } from '../src/transport.ts'
import type { Profile } from '../src/core.ts'
import { community } from '../lab/community.mjs'

test('three mobile profiles converge after concurrent batches, a poll, removal and two-epoch restore', async () => {
  const rows: object[] = []
  const transmit: typeof send = async (p, peer, event, entropy, active, save) => {
    const pending = await prepare(p, peer, event, entropy, rows.length + 1, 200, '10')
    const next = { ...p, pending }
    await save(next)
    rows.push({
      validated: true,
      ledger_index: 201 + Math.floor(rows.length / 2),
      hash: pending.hash,
      meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1', TransactionIndex: rows.length % 2 },
      tx_json: decode(pending.blob),
    })
    return next
  }
  await community(async () => ({
    active: () => true,
    send: transmit,
    read: async (p: Profile) => merge(p, rows.slice().reverse(), 220),
    finish: () => assert.equal(rows.length, 17),
  }))
})
