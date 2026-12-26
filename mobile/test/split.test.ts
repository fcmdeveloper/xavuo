import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { generate, identify, financialKey, encodeProfile, decodeProfile } from '../src/core.ts'
import { pair, mine, parseCode, publicCode, seal, open, activate } from '../src/envelope.ts'
import { hasRealKeys, switchWallet } from '../src/realms.ts'
import { snapshot, readBundle, restoreEntry, WrongIdentity } from '../src/transfer.ts'
import { Mismatch, reconstruct } from '../src/recovery.ts'

import { completed, continueEntry } from '../src/recoveryWords.ts'

const entropy = async () => randomBytes(48)
const words = generate(randomBytes(48))
const only = { mnemonic: words.mnemonic, passphrase: '' }
const other = generate(randomBytes(48))
const full = await identify(words, false, 'split')
const funds = await identify(only, false, 'funds')
const old = await identify(other)

test('split derivation has stable addresses and fingerprints on each network', async () => {
  const fixture = generate(new Uint8Array(48).fill(255, 32))
  const expected = [
    [
      'r3DrnVSopVzVoAZuqvXktD8GhggM1dzJwB',
      'ded7f1c8b593f0c531e52364772f74e7f252aa2ed2f7813f9304dcdfc6e108af',
    ],
    [
      'rKkv2Vw2nXrzfKW8wiPpnw1xBayZBMvJp8',
      '17f4a07e3162b774212e014153829146f45ee1e6bc8960becfa7c4480cf07611',
    ],
  ]
  for (const real of [false, true]) {
    const p = await identify(fixture, real, 'split')
    assert.deepEqual([p.account, p.pin], expected[Number(real)])
    const restored = await identify({ ...fixture, passphrase: '' }, real, 'funds')
    assert.equal(financialKey(restored), p.keys!.transport)
    assert.equal(restored.account, p.account)
    assert.equal(hasRealKeys(restored), real)
    assert.equal(
      switchWallet(old, real ? 'Mainnet' : 'Testnet', restored.account, restored).account,
      p.account
    )
  }
})
test('funds recovery never constructs a messaging identity and cannot change a pre-existing one', async () => {
  assert.equal(full.account, funds.account)
  assert.equal(funds.keys, undefined)
  assert.equal(financialKey({ ...funds, keys: full.keys }), undefined)
  assert.equal(financialKey({ ...full, fundsKey: funds.fundsKey }), undefined)
  assert.throws(() => mine(funds))
  assert.notEqual((await identify(words)).account, full.account)
  await assert.rejects(identify(only))
  await assert.rejects(identify(only, false, 'split'))
  await assert.rejects(identify(words, false, 'funds'))
  await assert.rejects(identify({ ...words, mnemonic: '' }, false, 'split'))
  await assert.rejects(activate(funds, other))
  await assert.rejects(activate(full, words))
  const upgraded = await activate({ ...funds, walletColor: 3 }, words)
  assert.equal(upgraded.walletColor, 3)
  assert.equal(upgraded.fundsKey, undefined)
  assert.deepEqual(mine(upgraded), mine(full))
  assert.deepEqual(mine(await activate({ ...old, keys: undefined }, other)), mine(old))
})
test('split and legacy contacts interoperate. Only the original chat key restores direct messages', async () => {
  const alternate = await identify({ ...words, passphrase: other.passphrase }, false, 'split')
  assert.equal(full.account, alternate.account)
  assert.notEqual(full.pin, alternate.pin)
  const contact = parseCode(publicCode(mine(old)))
  const me = parseCode(publicCode(mine(full)))
  const { frame } = await seal(pair(old, me), me, 'Cross version', entropy)
  assert.equal(
    open(pair(await activate(funds, words), contact), contact, old.account, full.account, frame).text,
    'Cross version'
  )
  assert.throws(() => open(pair(alternate, contact), contact, old.account, full.account, frame))
  const read = async (p: typeof full) => {
    assert.equal(p.pin, full.pin)
    return {
      profile: { ...p, coverage: { low: 1, high: 100, origin: true, gap: false } },
      more: false,
      pages: 1,
      outcome: 'synced' as const,
    }
  }
  await reconstruct(words, full.pin, contact, () => true, undefined, read, 'split')
  await assert.rejects(
    reconstruct(words, full.pin, contact, () => true, undefined, read, 'legacy'),
    Mismatch
  )
})
test('authenticated backup restores legacy, split and funds-only entries without widening access', async () => {
  const session = { key: randomBytes(32), proof: 'local' }
  for (const [p, w] of [
    [full, words],
    [funds, only],
    [old, other],
  ] as const) {
    const resumed = decodeProfile(encodeProfile(p, session, await entropy()), session)
    for (const include of [true, false]) {
      const [entry] = readBundle(await snapshot(resumed, '0001', include, entropy)).entries
      assert.equal(entry.recovery, p.recovery)
      if (!include) {
        assert.ok(!entry.keys && !entry.fundsKey)
        if (p === full)
          await assert.rejects(restoreEntry(entry, { ...words, passphrase: other.passphrase }), WrongIdentity)
      }
      const recovered = await restoreEntry(entry, include ? undefined : w)
      assert.equal(recovered.account, p.account)
      assert.equal(recovered.recovery, p.recovery)
      assert.deepEqual(recovered.keys, p.keys)
      assert.equal(recovered.fundsKey, p.fundsKey)
      await assert.rejects(restoreEntry({ ...entry, recovery: p.recovery ? undefined : 'split' }, w))
    }
  }
})

test('the guided form only stops at 24 for funds, and funds backups cannot carry private messages', async () => {
  const values = words.mnemonic.split(' ')
  const seed = continueEntry(values, false)
  assert.deepEqual(completed(seed, true), only)
  assert.equal(completed(seed), undefined)
  assert.equal(completed({ ...seed, stage: 'review' }, true), undefined)
  assert.equal(completed(continueEntry(values.slice(0, 23), false), true), undefined)
  const done = continueEntry([...values, ...words.passphrase.split(' ')], true)
  assert.equal(completed(done, true), undefined)
  assert.deepEqual(completed(done), words)
  await assert.rejects(snapshot({ ...funds, messages: [{ title: 'x', body: 'y' }] }, '0001', false, entropy))
})
