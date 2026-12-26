import { appearance } from '../src/avatars.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { randomBytes, pbkdf2Sync } from 'node:crypto'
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
const {
  copyAddress,
  verifyCurrentPin,
  changePin,
  ReusedPin,
  PinBioCancelled,
  PinStorageUncertain,
  unlock,
  unlockBio,
  lockStatus,
  readDeviceAccess,
  allowDeviceAccess,
  requireAppLock,
} = await import('../src/device.ts')
hooks.deregister()
async function setup() {
  const session = { key: randomBytes(32), proof: 'temporary.proof' }
  const profile = {
    ...(await identify(generate(randomBytes(48)))),
    idleMinutes: 0 as const,
    walletColor: 4,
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

async function pinFixture() {
  const profile = {
    ...(await identify(generate(randomBytes(48)))),
    notes: [{ title: 'A', body: 'B' }],
    walletColor: 4,
    chatStyle: { color: 3, pattern: 1 },
    pending: { blob: 'queued', hash: 'h', sequence: 1, last: 2, to: 'local', id: 'id' },
  }
  const derive = async (pin: string, proof: string) => ({
    proof,
    key: pbkdf2Sync(pin, proof, 10, 32, 'sha256').toString('base64'),
  })
  const proof = 'active.proof'
  const session = { proof, key: Buffer.from((await derive('012345', proof)).key, 'base64') }
  let blob = encodeProfile(profile, session, randomBytes(48))
  const slots = new Map<string, string>()
  const retired: string[] = []
  const api = Object.assign(NativeModules.XavuoDevice, {
    load: async () => blob,
    save: async (v: string) => {
      blob = v
      return true
    },
    random: async () => randomBytes(48).toString('base64'),
    preparePin: async (expected: string) => {
      assert.equal(JSON.parse(blob)[1], expected)
      return randomBytes(16).toString('hex') + '.new'
    },
    retirePin: async (id: string) => {
      assert.notEqual(id, JSON.parse(blob)[1].split('.')[0])
      retired.push(id)
      return true
    },
    derive,
    clearBio: async (id: string) => {
      slots.delete('bio' + id)
      return true
    },
    biometric: async (id: string, v: string) => {
      if (v) slots.set('bio' + id, v)
      return slots.get('bio' + id) ?? ''
    },
    deviceAccess: async (id: string, op: string, v: string) => {
      if (op === 'store') slots.set(id, v)
      if (op === 'clear') slots.delete(id)
      return slots.get(id) ?? ''
    },
  })
  const rotate = (
    mode: 'device' | 'bio' | 'pin' = 'pin',
    active = () => true,
    pin = '654321',
    repeat = pin
  ) => changePin(session, pin, repeat, mode, active, 'title', 'cancel')
  return { api, session, profile, rotate, retired, slots }
}
test('current PIN, mismatch, format and reuse are checked before replacement', async () => {
  const { api, session, rotate, retired } = await pinFixture()
  const before = await api.load()
  await assert.rejects(verifyCurrentPin('123456', session))
  await verifyCurrentPin('012345', session)
  await assert.rejects(
    rotate('pin', () => true, '012345'),
    ReusedPin
  )
  await assert.rejects(rotate('pin', () => true, '654321', '123456'))
  await assert.rejects(rotate('pin', () => true, '12345'))
  assert.equal(await api.load(), before)
  assert.equal(retired.length, 0)
})
test('PIN rotation retains profile and preferred access, old PIN stops opening it', async () => {
  for (const mode of ['pin', 'bio', 'device'] as const) {
    const { session, profile, rotate, retired, slots } = await pinFixture()
    if (mode !== 'pin') slots.set(mode === 'bio' ? 'bioactive' : 'active', session.key.toString('base64'))
    const result = await rotate(mode)
    assert.ok(result.cleaned)
    assert.deepEqual(retired, ['active'])
    assert.notEqual(result.session.proof, session.proof)
    assert.deepEqual((await unlock('654321')).profile, profile)
    await assert.rejects(unlock('012345'))
    assert.equal(slots.has('bioactive') || slots.has('active'), false)
    if (mode === 'bio') assert.deepEqual((await unlockBio('title', 'cancel')).profile, profile)
    if (mode === 'device') assert.deepEqual((await readDeviceAccess())?.profile, profile)
  }
})
test('cancelled prompt, interrupted session and failed save preserve prior access', async () => {
  for (const kind of ['bio', 'save', 'lock']) {
    const { api, rotate, session, slots, retired } = await pinFixture()
    slots.set('bioactive', session.key.toString('base64'))
    let live = true
    if (kind === 'save')
      api.save = async () => {
        throw Error()
      }
    if (kind === 'bio')
      api.biometric = async () => {
        throw Error()
      }
    if (kind === 'lock') {
      const bio = api.biometric
      api.biometric = async (...args: Parameters<typeof bio>) => {
        live = false
        return bio(...args)
      }
    }
    await assert.rejects(
      rotate('bio', () => live),
      kind === 'bio' ? PinBioCancelled : Error
    )
    assert.equal(slots.size, 1)
    assert.ok(slots.has('bioactive'))
    assert.equal(retired.length, 1)
    assert.equal((await unlock('012345')).session.proof, session.proof)
  }
})
test('save acknowledgement loss checks the actual file, unreadable result retires neither key', async () => {
  for (const lost of [true, false]) {
    const { api, rotate, retired, profile } = await pinFixture()
    const save = api.save,
      load = api.load
    api.save = async (v: string) => {
      await save(v)
      if (lost)
        api.load = async () => {
          throw Error()
        }
      throw Error()
    }
    if (lost) await assert.rejects(rotate(), PinStorageUncertain)
    else assert.ok((await rotate()).cleaned)
    assert.deepEqual(retired, lost ? [] : ['active'])
    api.load = load
    assert.deepEqual((await unlock('654321')).profile, profile)
  }
})

test('wallet themes stay separate and explicit chat colors survive a wallet color change', () => {
  assert.deepEqual(appearance({ walletColor: 2 }), { wallet: 2, chat: 2, inherit: true })
  assert.deepEqual(appearance({ walletColor: 3, chatStyle: { color: 0 } }), {
    wallet: 3,
    chat: 0,
    inherit: false,
  })
  assert.deepEqual(appearance({ walletColor: 4, chatStyle: {} }), { wallet: 4, chat: 4, inherit: true })
  assert.deepEqual(appearance({ walletColor: 99 }), { wallet: 0, chat: 0, inherit: true })
})

test('address copy writes just a classic account and rejects contact cards', async () => {
  const { profile } = await pinFixture()
  const writes: string[] = []
  NativeModules.XavuoDevice.copyAddress = async (a: string) => writes.push(a)
  await copyAddress(profile.account)
  await assert.rejects(copyAddress('xavuo-tn-v2.' + profile.account + '.public'))
  await assert.rejects(copyAddress(profile.pin))
  assert.deepEqual(writes, [profile.account])
})

test('one profile read checks biometric enrollment and falls back to PIN if unavailable', async () => {
  const { blob } = await setup()
  const native = NativeModules.XavuoDevice
  let reads = 0
  native.load = async () => {
    reads++
    return blob
  }
  native.hasBio = async (id: string) => id === 'temporary'
  assert.deepEqual(await lockStatus(), { exists: true, enabled: true })
  assert.equal(reads, 1)
  native.hasBio = async () => {
    throw Error('Unavailable')
  }
  assert.deepEqual(await lockStatus(), { exists: true, enabled: false })
  native.load = async () => null
  assert.deepEqual(await lockStatus(), { exists: false, enabled: false })
  native.load = async () => {
    throw Error('Disk')
  }
  await assert.rejects(lockStatus(), /Disk/)
})
