import assert from 'node:assert/strict'
import test from 'node:test'
import { randomBytes } from 'node:crypto'
import { generate, identify } from '../src/core.ts'
import { walletId, switchWallet } from '../src/realms.ts'
import { configureReads, readsEnabled } from '../src/receipts.ts'

test('wallet settings affect only the chosen network and wallet and never enable public Mainnet spending', async () => {
  const a = await identify(generate(randomBytes(48)))
  const b = await identify(generate(randomBytes(48)))
  const other = { ...a, mainnet: true as const }
  const p = { ...a, otherWallets: [b, other] }
  const configured = configureReads(p, walletId(b), 240)
  assert.equal(configured.account, a.account)
  assert.equal(readsEnabled(configured), false)
  const activeB = switchWallet(configured, 'Testnet', b.account)
  assert.equal(readsEnabled(activeB), true)
  const off = configureReads({ ...activeB, readCandidates: ['test'] }, walletId(b))
  assert.equal(readsEnabled(off), false)
  assert.equal(off.readCandidates, undefined)
  assert.throws(() => configureReads(p, walletId(other), 241))
  assert.throws(() => configureReads(other, walletId(other), 241))
  assert.throws(() => configureReads(p, walletId(b), 0))
  assert.equal(
    readsEnabled({
      ...other,
      autoReadAfter: 241,
      realReadPermit: { wallet: walletId(other), after: 241, limit: 100 },
    }),
    false
  )
})
