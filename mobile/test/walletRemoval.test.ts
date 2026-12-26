import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { generate, identify, encodeProfile, decodeProfile, type Profile } from '../src/core.ts'
import { wallets, walletId, realm, switchWallet } from '../src/realms.ts'
import {
  authorizeRemoval,
  backupWallet,
  withoutWallet,
  holdings,
  pendingWrites,
} from '../src/walletRemoval.ts'
import { snapshot, readBundle, restoreEntry, combine } from '../src/transfer.ts'
const random = async () => new Uint8Array(randomBytes(48))
const words = generate(await random())
const a = {
  ...(await identify(words)),
  notes: [{ title: 'local', body: 'fixture-only' }],
  unread: ['one'],
  alerts: { badge: true, background: true },
}
const bWords = generate(await random()),
  b = await identify(bWords)
const main = await identify(generate(await random()), true)
const p = { ...a, otherWallets: [main, b] }
const id = walletId(a)
test('deleting active account selects same network and removes its local keys and data after reopening', async () => {
  const session = { key: randomBytes(32), proof: 'test' }
  const result = withoutWallet(p, id)
  const restored = decodeProfile(encodeProfile(result, session, await random()), session)
  assert.deepEqual(restored, { ...b, otherWallets: [main] })
  for (const str of [a.account, a.pin, 'fixture-only', ...Object.values(a.keys!)])
    assert.ok(!JSON.stringify(restored).includes(str))
  assert.equal(wallets(p).length, 3)
  assert.deepEqual(switchWallet(restored, 'Mainnet').keys, main.keys)
})
test('inactive removal preserves the active wallet, including an identical address on the other network', () => {
  const mirror = { ...b, mainnet: true as const }
  const current = { ...a, otherWallets: [mirror, b] }
  assert.deepEqual(withoutWallet(current, walletId(b)), { ...a, otherWallets: [mirror] })
  assert.throws(() => withoutWallet(current, walletId(mirror)))
  assert.throws(() => withoutWallet({ ...a, otherWallets: [a] }, id))
  assert.throws(() => withoutWallet(p, 'Testnet.missing'))
})
test('empty networks have no credentials or inherited data, and can add a wallet again', () => {
  const empty = withoutWallet({ ...a, otherWallets: [main] }, id)
  assert.equal(empty.account, '')
  assert.equal(realm(empty), 'Testnet')
  assert.equal(empty.keys, undefined)
  assert.deepEqual(empty.otherWallets, [main])
  assert.deepEqual(switchWallet(empty, 'Testnet', b.account, b).keys, b.keys)
  const final = withoutWallet(main, walletId(main))
  assert.equal(wallets(final).length, 0)
  assert.equal(realm(final), 'Mainnet')
  assert.deepEqual(final.notes, [])
  assert.equal(final.pin, '')
  assert.throws(() => withoutWallet(final, walletId(final)))
})
test('single-wallet backup never contains other identities and can be restored into an empty network', async () => {
  for (const w of [a, b]) {
    const target = backupWallet(p, walletId(w))
    for (const keys of [false, true]) {
      const bundle = readBundle(await snapshot(target, '0001', keys, random))
      assert.equal(bundle.entries.length, 1)
      assert.equal(bundle.entries[0].account, w.account)
      const recovered = await restoreEntry(bundle.entries[0], keys ? undefined : w === a ? words : bWords)
      const merged = combine(withoutWallet(a, id), [recovered], [])
      assert.deepEqual(merged.keys, w.keys)
      assert.equal(wallets(merged).length, 1)
      if (w === a) assert.deepEqual(merged.notes, a.notes)
    }
  }
})
test('no commit on cancellation, failed authentication, stale sessions or an unknown target', async () => {
  let runs = 0,
    live = true
  const current = () => live
  const store = async (next: Profile) => {
    runs++
    assert.equal(next.account, b.account)
  }
  assert.equal(await authorizeRemoval(p, id, async () => false, current, store), false)
  await assert.rejects(
    authorizeRemoval(
      p,
      id,
      async () => {
        throw Error('cancel')
      },
      current,
      store
    )
  )
  await assert.rejects(authorizeRemoval(p, 'missing', async () => true, current, store))
  await assert.rejects(
    authorizeRemoval(
      p,
      id,
      async () => {
        live = false
        return true
      },
      current,
      store
    )
  )
  assert.equal(runs, 0)
  live = true
  await assert.rejects(
    authorizeRemoval(
      p,
      id,
      async () => true,
      current,
      async () => {
        throw Error('disk')
      }
    )
  )
  assert.equal(wallets(p).length, 3)
  assert.equal(await authorizeRemoval(p, id, async () => true, current, store), true)
  assert.equal(runs, 1)
})
test('review uses the same validated height and includes reserved XRP, issued assets and NFTs without signing', async () => {
  const commands: string[] = []
  const call = async (cmd: string, params: any) => {
    commands.push(cmd)
    if (cmd === 'server_state')
      return { state: { validated_ledger: { seq: 45, reserve_base: 1000000, reserve_inc: 200000 } } }
    assert.equal(params.account, b.account)
    assert.equal(params.ledger_index, 45)
    const base = { validated: true, account: b.account, ledger_index: 45 }
    if (cmd === 'account_info')
      return { ...base, account_data: { Account: b.account, Sequence: 1, OwnerCount: 1, Balance: '1200000' } }
    if (cmd === 'account_lines')
      return {
        ...base,
        lines: ['-1', '0', '0e-4', '3.1e-9'].map((balance) => ({
          balance,
          account: a.account,
          currency: 'USD',
          limit: '1',
        })),
      }
    if (cmd === 'account_nfts')
      return { ...base, account_nfts: [{ NFTokenID: 'A'.repeat(64), Issuer: a.account }] }
    throw Error(cmd)
  }
  assert.deepEqual(await holdings(call, b.account, 44), {
    funded: true,
    hasValue: true,
    balance: '1.2 XRP',
    tokens: 1,
    nfts: 1,
  })
  assert.deepEqual(commands, ['server_state', 'account_info', 'account_lines', 'account_nfts'])
  const partial = await holdings(
    (cmd, args) => (cmd === 'account_nfts' ? Promise.reject(Error('offline')) : call(cmd, args)),
    b.account,
    44
  )
  assert.ok(partial.funded && partial.nfts === null && partial.tokens === 1)
  assert.deepEqual(
    await holdings(
      (cmd, args) => (cmd === 'account_info' ? Promise.resolve(null) : call(cmd, args)),
      b.account,
      44
    ),
    { funded: false }
  )
  await assert.rejects(holdings(call, b.account, 46))
})
test('pending jobs are visible to the warning and block backups', async () => {
  assert.equal(pendingWrites(a), false)
  for (const key of ['paymentJob', 'trustJob', 'publicJob', 'pending', 'vaultJob', 'groupQueue']) {
    const w = { ...a, [key]: key === 'groupQueue' ? [{}] : {} }
    assert.equal(pendingWrites(w), true)
    await assert.rejects(snapshot(w, '0001', true, random))
  }
})
