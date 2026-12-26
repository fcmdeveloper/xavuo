import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { randomBytes } from 'node:crypto'
import { generate, identify, encodeProfile, decodeProfile } from '../src/core.ts'

// Test only the client policy and encrypted profile round trip. Native storage
// and authentication prompts require their own device tests.
const mock =
  'data:text/javascript,' +
  encodeURIComponent(
    'export const NativeModules={XavuoDevice:{}};export const PermissionsAndroid={},Platform={};'
  )
const hooks = registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'react-native') return { shortCircuit: true, url: mock }
    if (specifier === './core' && ctx.parentURL?.endsWith('/src/device.ts')) return next('./core.ts', ctx)
    return next(specifier, ctx)
  },
})
const { NativeModules } = await import('react-native')
const { readDeviceAccess, allowDeviceAccess, requireAppLock } = await import('../src/device.ts')
hooks.deregister()
async function setup() {
  const session = { key: randomBytes(32), proof: 'temporary.proof' }
  const profile = {
    ...(await identify(generate(randomBytes(48)))),
    idleMinutes: 0 as const,
    chatStyle: { color: 3, pattern: 1 },
  }
  const blob = encodeProfile(profile, session, randomBytes(48))
  let slot = '',
    cleared = false
  Object.assign(NativeModules.XavuoDevice, {
    load: async () => blob,
    deviceAccess: async (id: string, action: string, value: string) => {
      assert.equal(id, 'temporary')
      if (action === 'store') slot = value
      if (action === 'clear') slot = ''
      return action === 'read' ? slot : ''
    },
    clearBio: async () => {
      cleared = true
    },
  })
  return { session, profile, blob, cleared: () => cleared }
}
test('Never is independent of device access, re-locking preserves the encrypted profile', async () => {
  const { session, profile, blob, cleared } = await setup()
  assert.equal(await readDeviceAccess(), undefined)
  await allowDeviceAccess(session, () => true)
  assert.equal(cleared(), true)
  assert.deepEqual((await readDeviceAccess())?.profile, profile)
  await requireAppLock(session)
  assert.equal(await readDeviceAccess(), undefined)
  assert.deepEqual(decodeProfile(blob, session), profile)
})
test('device access is rolled back when interrupted, unreadable or unable to remove biometry', async () => {
  for (const stop of [1, 2, 3, 4]) {
    const { session } = await setup()
    let tick = 0
    await assert.rejects(allowDeviceAccess(session, () => ++tick !== stop))
    assert.equal(await readDeviceAccess(), undefined)
  }
  const { session, cleared } = await setup()
  await assert.rejects(allowDeviceAccess({ ...session, key: randomBytes(32) }, () => true))
  assert.equal(cleared(), false)
  assert.equal(await readDeviceAccess(), undefined)
  NativeModules.XavuoDevice.clearBio = async () => {
    throw Error('Unavailable')
  }
  await assert.rejects(allowDeviceAccess(session, () => true))
  assert.equal(await readDeviceAccess(), undefined)
})
