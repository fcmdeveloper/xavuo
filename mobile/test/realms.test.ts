import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { generate, identify, encodeProfile, decodeProfile, type Profile } from '../src/core.ts'
import { publicCode, mine, pair, parseCode, seal, open } from '../src/envelope.ts'
import {
  realm,
  wallets,
  quickWallets,
  switchWallet,
  selectRuntime,
  hasRealKeys,
  privateMode,
  requireWallet,
  verifiedHeight,
} from '../src/realms.ts'
import { watchAddress, addWatch, watchNFTs } from '../src/nftWatch.ts'
import { prepare, sync, fund } from '../src/transport.ts'
const rng = async () => randomBytes(48)
test('quick picker excludes watch addresses, empty networks and wallets on other networks', async () => {
  const one = await identify(generate(await rng()))
  const two = await identify(generate(await rng()))
  const mixed = {
    ...one,
    nftWatch: [watchAddress('Testnet', two.account)],
    otherWallets: [{ ...one, mainnet: true as const }],
  }
  assert.deepEqual(quickWallets(one), [])
  assert.deepEqual(quickWallets(mixed), [])
  assert.deepEqual(quickWallets(switchWallet(one, 'Mainnet')), [])
  const active = switchWallet(mixed, 'Testnet', two.account, two)
  assert.deepEqual(
    quickWallets(active).map((w) => w.account),
    [two.account, one.account]
  )
  assert.deepEqual(quickWallets(switchWallet(active, 'Mainnet')), [])
  const main = switchWallet(active, 'Mainnet', two.account, { ...two, mainnet: true })
  assert.deepEqual(
    quickWallets(main).map((w) => w.account),
    [two.account, one.account]
  )
})

test('quick picker exposes only display fields and preserves wallet data across a switch', async () => {
  const first = {
    ...(await identify(generate(await rng()))),
    persona: { name: 'Lago', avatar: 11, bio: 'private' },
    walletColor: 2,
    unread: ['a'],
    notes: [{ title: 'one', body: 'two' }],
  }
  const second = await identify({ ...generate(await rng()), passphrase: '' }, false, 'funds')
  const active = switchWallet(first, 'Testnet', second.account, second)
  assert.deepEqual(quickWallets(active), [
    { account: second.account, name: '', avatar: 0, color: 0, selected: true, fundsOnly: true },
    { account: first.account, name: 'Lago', avatar: 11, color: 2, selected: false, fundsOnly: false },
  ])
  const back = switchWallet(active, realm(active), first.account)
  assert.deepEqual(back.notes, first.notes)
  assert.deepEqual(back.unread, first.unread)
  assert.equal(quickWallets(back)[0].account, first.account)
  assert.equal(quickWallets(back)[0].selected, true)
  assert.equal(quickWallets(back)[1].selected, false)
  assert.deepEqual(switchWallet(back, 'Testnet', second.account), active)
})

test('switching into an empty realm never inherits the other profile or its queues, and the selection persists encrypted', async () => {
  const words = generate(await rng())
  const base = await identify(words),
    real = await identify(words, true)
  assert.notEqual(base.account, real.account)
  assert.notDeepEqual(base.keys, real.keys)
  const old = {
    ...base,
    quickSend: true,
    persona: { name: 'north', avatar: 1, bio: '' },
    unread: ['u'],
    coverage: { low: 1, high: 123, origin: true, gap: false },
    notes: [{ title: 'one', body: 'two' }],
    pending: { id: 'a', blob: 'test', hash: 'hash', to: 'destination', sequence: 1, last: 111 },
  }
  const empty = switchWallet(old, 'Mainnet')
  assert.equal(empty.account, '')
  assert.equal(empty.keys, undefined)
  assert.deepEqual(empty.notes, [])
  assert.equal(empty.pending, undefined)
  const main = switchWallet(empty, 'Mainnet', real.account, real)
  assert.equal(realm(main), 'Mainnet')
  assert.equal(main.quickSend, undefined)
  assert.equal(main.persona, undefined)
  assert.equal(main.coverage, undefined)
  assert.equal(main.unread, undefined)
  const extra = await identify(generate(await rng()), true)
  const second = switchWallet(main, 'Mainnet', extra.account, extra)
  assert.equal(wallets(second).length, 3)
  assert.throws(() => switchWallet(second, 'Mainnet', real.account, real))
  assert.throws(() => switchWallet(second, 'Testnet', real.account))
  const session = { key: randomBytes(32), proof: 'fixture' }
  const blob = encodeProfile(second, session, await rng())
  assert.equal(blob.includes(real.account), false)
  const restored = decodeProfile(blob, session)
  assert.equal(restored.account, extra.account)
  const again = switchWallet(restored, 'Testnet')
  assert.ok(hasRealKeys(again))
  assert.deepEqual(again.pending, old.pending)
  assert.deepEqual(again.notes, old.notes)
  assert.equal(switchWallet(again, 'Mainnet').account, extra.account)
  assert.equal(switchWallet(again, 'Mainnet', real.account).account, real.account)
  assert.ok(again.otherWallets!.every((x) => !x.otherWallets))
})
test('a public address is scoped by network, and a watched address is never a signing wallet', async () => {
  const p = await identify(generate(await rng()))
  const a = watchAddress('Testnet', p.account),
    b = watchAddress('Mainnet', p.account)
  const list = addWatch([a], b)
  assert.equal(list.length, 2)
  assert.equal(addWatch(list, b), list)
  assert.throws(() => watchAddress('Mainnet', 'not a public address'))
  const empty = switchWallet(p, 'Mainnet')
  const back = switchWallet({ ...empty, nftWatch: [b] }, 'Testnet')
  assert.equal(back.nftWatch, undefined)
  assert.deepEqual(switchWallet(back, 'Mainnet').nftWatch, [b])
  assert.equal(wallets(back).length, 1)
  await assert.rejects(watchNFTs(b, new AbortController().signal), /Inactive/)
})
test('network labels, contact cards and message authentication cannot mix across networks', async () => {
  const p = await identify(generate(await rng()), true),
    q = await identify(generate(await rng()), true)
  const tn = await identify(generate(await rng()))
  const code = publicCode(mine(q)),
    peer = parseCode(code, true)
  assert.throws(() => parseCode(code))
  assert.throws(() => parseCode(publicCode(mine(tn)), true))
  assert.throws(() => pair(tn, peer))
  const a = pair(p, peer),
    b = pair(q, parseCode(publicCode(mine(p)), true))
  const { frame } = await seal(a, peer, 'example', rng)
  assert.equal(open(b, b.peers![0], p.account, q.account, frame).text, 'example')
  assert.throws(() => open(tn, peer, p.account, q.account, frame))
  const info = (network_id: number) =>
    JSON.stringify({
      id: 1,
      status: 'success',
      result: { info: { network_id, validated_ledger: { seq: 20, age: 1 }, complete_ledgers: '1-20' } },
    })
  assert.equal(verifiedHeight(info(0), 'Mainnet'), 20)
  assert.throws(() => verifiedHeight(info(1), 'Mainnet'))
  assert.throws(() => verifiedHeight(info(0), 'Testnet'))
  assert.equal(privateMode, false)
  selectRuntime(a, async () => {
    throw Error('unexpected prompt')
  })
  try {
    assert.throws(() => requireWallet(tn))
    assert.throws(() => requireWallet(b))
    await assert.rejects(
      prepare(
        a,
        peer,
        'example',
        rng,
        10,
        12,
        '10',
        async () => {},
        () => true
      ),
      /disabled/
    )
    await assert.rejects(
      sync(a, () => true, true),
      /resubmission/
    )
    await assert.rejects(
      fund(a.account, () => true),
      /Testnet only/
    )
  } finally {
    selectRuntime()
  }
})

test('a fresh Mainnet installation starts with an empty Testnet and retains each selected wallet', async () => {
  const a = await identify(generate(await rng()), true)
  const b = await identify(generate(await rng()))
  const empty = switchWallet(a, 'Testnet')
  assert.equal(realm(empty), 'Testnet')
  assert.equal(empty.account, '')
  assert.equal(empty.keys, undefined)
  const active = switchWallet(empty, 'Testnet', b.account, b)
  assert.equal(active.account, b.account)
  assert.equal(switchWallet(active, 'Mainnet').account, a.account)
  const { inspectContact } = await import('../src/social.ts')
  assert.equal(inspectContact(a, publicCode(mine(b))).kind, 'wrongRealm')
  assert.equal(inspectContact(b, publicCode(mine(a))).kind, 'wrongRealm')
})
