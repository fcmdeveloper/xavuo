import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { AvatarDisk, previewSlot } from '../src/avatarDisk.ts'
import { walletLabel } from '../src/realms.ts'
import type { Profile } from '../src/core.ts'

const token = { id: 'A'.repeat(64), issuer: 'fixture', ipfs: 'fixturePath' }
const image = 'data:image/jpeg;base64,AAAA'
const key = randomBytes(32)
const wallet = 'Testnet.fixture'
const disk = () => new AvatarDisk(new Map())
function medium() {
  const files = new Map<string, string>()
  return {
    files,
    entropy: async () => randomBytes(48),
    save: async (slot: string, val: string) => {
      files.set(slot, val)
    },
    load: async (slot: string) => files.get(slot) ?? null,
  }
}
test('preview survives unlock only with the correct session key, wallet, network and authenticated bytes', async () => {
  const storage = medium()
  const first = disk()
  await first.start(key, wallet, storage)
  first.record('holder', { ...token, ipfs: undefined, image })
  await first.flush()
  first.stop()
  assert.equal(first.get('holder'), undefined)
  const blob = storage.files.get(previewSlot(key, wallet))!
  assert.ok(blob.length > 128)
  for (const str of ['holder', 'fixture', image, token.id]) assert.ok(!blob.includes(str))
  const warm = disk()
  await warm.start(key, wallet, storage)
  assert.equal(warm.get('holder')?.image, image)
  assert.equal(warm.get('holder', Date.now() + 86400000), undefined)
  warm.stop()
  for (const [k, w, data] of [
    [key, 'Testnet.other', blob],
    [key, 'Mainnet.fixture', blob],
    [randomBytes(32), wallet, blob],
    [key, wallet, blob.slice(0, 40) + '!!' + blob.slice(42)],
  ] as const) {
    const fake = disk()
    await fake.start(k, w, { ...storage, load: async () => data })
    assert.equal(fake.get('holder'), undefined)
    fake.stop()
  }
})
test('verified removal overrides a delayed load, late callbacks do not refill a locked cache', async () => {
  const storage = medium()
  const first = new AvatarDisk(new Map([[token.ipfs, image]]))
  await first.start(key, wallet, storage)
  first.record('contact', token)
  await first.flush()
  first.stop()
  const images = new Map<string, string>()
  const next = new AvatarDisk(images)
  const load = next.start(key, wallet, storage)
  next.record('contact')
  await load
  assert.equal(next.get('contact'), undefined)
  const locked = disk()
  const late = locked.start(key, wallet, storage)
  locked.stop()
  await late
  assert.equal(locked.get('contact'), undefined)
  await next.flush()
  next.stop()
  assert.equal(storage.files.get(previewSlot(key, wallet)), '')
})
test('wallet label disambiguates identical names on the same network', () => {
  const p = { account: 'rExample1234567', persona: { name: 'Lago' } } as Profile
  assert.equal(walletLabel(p), 'Lago')
  assert.match(walletLabel({ ...p, otherWallets: [{ ...p, account: 'rOther' }] }), /34567/)
  assert.equal(walletLabel({ ...p, otherWallets: [{ ...p, mainnet: true }] }), 'Lago')
  assert.match(walletLabel({ ...p, persona: undefined }), /234567/)
})
