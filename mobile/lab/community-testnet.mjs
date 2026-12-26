// Standalone and never imported by the app or test suite. Each invocation spends a fresh budget.
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { decode } from 'ripple-binary-codec'
import { selected, privateMode } from '../src/realms.ts'
import { fund, funded, send, sync } from '../src/transport.ts'
import { community } from './community.mjs'

if (process.argv.length !== 3 || process.argv[2] !== '--testnet-3-accounts-17-payments')
  throw Error('Explicit Testnet opt-in required')
let stopped = false
const active = () => !stopped && !privateMode && selected() === 'Testnet'
const signed = new Map()
const confirmed = new Map()
async function start(accounts) {
  assert.ok(active() && accounts.length === 3 && new Set(accounts).size === 3)
  for (const account of accounts) {
    await fund(account, active)
    for (let i = 0; !(await funded(account, active)); i++) {
      if (i === 15) throw Error('Funding timeout')
      await wait(2000)
    }
    console.log('Testnet account ready')
  }
  return {
    active,
    send(p, peer, event, entropy, check, save) {
      assert.ok(active() && !p.mainnet && event.kind === 'space')
      return send(p, peer, event, entropy, check, async (next) => {
        // The mobile transport awaits this callback before submitting any signed bytes.
        const { blob, hash } = next.pending
        const tx = decode(blob)
        const memo = tx.Memos[0].Memo.MemoData
        assert.ok(active() && signed.size < 17 && !signed.has(hash))
        assert.ok(
          tx.TransactionType === 'Payment' && tx.Amount === '1' && /^(?:[1-9][0-9]?|100)$/.test(tx.Fee)
        )
        assert.ok(accounts.includes(tx.Account) && accounts.includes(tx.Destination))
        assert.ok(
          tx.Account === p.account && tx.Destination === peer.card.account && tx.Account !== tx.Destination
        )
        assert.ok(tx.Memos.length === 1 && memo.length <= 2038 && memo.slice(102, 110) === '58563034')
        signed.set(hash, { from: tx.Account, to: tx.Destination, fee: tx.Fee, bytes: memo.length / 2 })
        await save(next)
      })
    },
    async read(p) {
      const expected = [...signed].filter(([, x]) => x.from === p.account || x.to === p.account)
      for (let attempt = 0; attempt < 18 && active(); attempt++) {
        if (attempt) await wait(1800)
        // Only read retries. No resubmission, even after a timeout.
        const result = await sync(p, active, false, 'rebuild').catch(() => null)
        if (!result) continue
        assert.ok(!result.more && !['failed', 'expired'].includes(result.outcome))
        const next = result.profile
        for (const x of next.letters ?? []) {
          const tx = signed.get(x.hash)
          assert.ok(tx && tx.to === x.to && tx.from === x.from && x.event?.kind === 'space')
          if (x.from !== p.account || confirmed.has(x.hash)) continue
          assert.equal(tx.fee, x.fee)
          confirmed.set(x.hash, x.ledger)
          console.log('Validated', confirmed.size, x.event.action, x.ledger, tx.fee, tx.bytes)
        }
        if (!next.pending && expected.every(([hash]) => next.letters?.some((x) => x.hash === hash)))
          return next
      }
      throw Error('Incomplete replay')
    },
    finish() {
      assert.equal(confirmed.size, 17)
      const ledgers = [...confirmed.values()]
      const fees = [...signed.values()].reduce((sum, x) => sum + Number(x.fee), 0)
      console.log('PASS Testnet', Math.min(...ledgers), Math.max(...ledgers), 'total fees in drops', fees)
    },
  }
}
try {
  await community(start)
} catch (error) {
  stopped = true
  // Never print profile contents, network payloads or key material on failure.
  const location = error.stack?.match(/community(?:-testnet)?\.mjs:\d+:\d+/)?.[0]
  console.error('Stopped', location, signed.size, 'signed', confirmed.size, 'validated')
  process.exitCode = 1
}
