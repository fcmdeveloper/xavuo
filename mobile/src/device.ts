import { isValidClassicAddress } from 'ripple-address-codec'
import { equalBytes } from '@noble/ciphers/utils.js'
import { NativeModules, PermissionsAndroid, Platform } from 'react-native'
import type { Stretch } from './vault'
import { base64, utf8 } from '@scure/base'
import { encodeProfile, decodeProfile, type Profile, type Session } from './core'

const native = NativeModules.XavuoDevice as {
  backupDocument(value: string): Promise<string | null>
  scan(): Promise<string | null>
  stopMove(): void
  listenMove(): Promise<string>
  readMove(): Promise<string>
  sendMove(host: string, port: number, packet: string): Promise<boolean>
  scanMLS(): Promise<string | null>
  mls(input: string): Promise<string | false>
  copyMessage(text: string): Promise<boolean>
  copyAddress(address: string): Promise<boolean>
  requestBadge(): Promise<boolean>
  hasTones(): Promise<boolean>
  alertTone(choice: number): void
  badge(count: number, label: string, announce: boolean): void
  watchActivity(address: string, high: number, count: number, sound: boolean, label: string): Promise<boolean>
  demoAlert(label: string, count: number, sound: boolean): Promise<boolean>
  deviceAccess(id: string, action: 'store' | 'clear' | 'read', value: string): Promise<string>
  hasBio(id: string): Promise<boolean>
  clearBio(id: string): Promise<boolean>
  biometric(id: string, value: string, title: string, cancel: string): Promise<string>
  resetLocal(reason: string): Promise<boolean>
  avatarCache(slot: string, operation: 'read' | 'write' | 'clear', blob: string): Promise<string | null>
  load(): Promise<string | null>
  save(data: string): Promise<boolean>
  vaultKey(value: string, context: string): Promise<string>
  preparePin(expected: string): Promise<string>
  retirePin(id: string): Promise<boolean>
  derive(code: string, proof: string): Promise<{ proof: string; key: string }>
  random(): Promise<string>
  tap(success: boolean): void
  preferences(value: string): Promise<string>
}
// Verify the platform's UTF-8 PBKDF2 provider once before trusting it with a vault.
// This public test vector is also checked by the portable recovery tests.
let verified = false
async function deriveVaultKey(value: string, salt: Uint8Array) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      native.vaultKey(value, base64.encode(salt)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Timeout')), 15000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
export const nativeStretch: Stretch = async (value, salt) => {
  try {
    if (!verified) {
      const check = await deriveVaultKey('XAVUO · 🌊', utf8.decode('XV05 compatibility check'))
      if (check !== '7OoiDSmJVvuzEmzcoHEJzyaTMCc5PRGYOZR/a5UuSPY=') throw Error('Provider')
      verified = true
    }
    return base64.decode(await deriveVaultKey(value, salt))
  } catch {
    throw new VaultKeyError()
  }
}
export class VaultKeyError extends Error {}
export const preferences = (value = '') => native.preferences(value)
export const tap = (success = false) => native.tap(success)
export const entropy = async () => base64.decode(await native.random())
export const avatarStorage = {
  load: (slot: string) => native.avatarCache(slot, 'read', ''),
  save: (slot: string, blob: string) => native.avatarCache(slot, 'write', blob),
  clear: () => native.avatarCache('', 'clear', ''),
  entropy,
}
export const resetLocal = (reason: string) => native.resetLocal(reason)
export const persist = async (profile: Profile, session: Session, active = () => true) => {
  const bytes = await entropy()
  if (!active()) throw Error()
  return native.save(encodeProfile(profile, session, bytes))
}
export async function unlock(code: string, create?: Profile) {
  const blob = (await native.load()) ?? null
  if (!/^\d{6}$/.test(code) || !!create !== (blob === null)) throw Error()
  const proof = blob === null ? '' : JSON.parse(blob)[1]
  if (!create && !proof) throw Error()
  const result = await native.derive(code, proof)
  const session = { proof: result.proof, key: base64.decode(result.key) }
  try {
    const profile = create ?? decodeProfile(blob!, session)
    if (create) await persist(create, session)
    return { session, profile }
  } catch (error) {
    session.key.fill(0)
    throw error
  }
}

export const hasTones = () => native.hasTones().catch(() => false)
export const alertTone = (choice = 1) => native.alertTone(choice)
export const badge = (count: number, label: string, announce = false) => native.badge(count, label, announce)
export const demoAlert = (label: string, count: number, sound: boolean) =>
  native.demoAlert(label, count, sound)
export const watchActivity = (p: Profile | undefined, label: string, invitations = 0) => {
  if (p?.mainnet || !p?.alerts?.badge || !p.alerts.background || !p.coverage?.high)
    return native.watchActivity('', 0, 0, false, '')
  return native.watchActivity(
    p.account,
    p.coverage.high,
    (p.unread?.length ?? 0) + invitations,
    !!p.alerts.sound,
    label
  )
}
export async function requestBadge() {
  if (
    Platform.OS === 'android' &&
    Number(Platform.Version) >= 33 &&
    (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS)) !==
      PermissionsAndroid.RESULTS.GRANTED
  )
    return false
  return native.requestBadge()
}
const slot = (proof: string) => proof.split('.')[0]
// Detect the local profile and its biometric setting with a single read.
// Never retain ciphertext or a session key across the locked screen.
export async function lockStatus() {
  const blob = await native.load()
  if (blob == null) return { exists: false, enabled: false }
  try {
    const enabled = await native.hasBio(slot(JSON.parse(blob)[1]))
    return { exists: true, enabled }
  } catch {
    return { exists: true, enabled: false }
  }
}
export async function configureBio(session: Session, enable: boolean, title: string, cancel: string) {
  const id = slot(session.proof)
  if (enable) await native.biometric(id, base64.encode(session.key), title, cancel)
  else await native.clearBio(id)
}
export async function unlockBio(title: string, cancel: string) {
  const blob = await native.load()
  if (!blob) throw Error()
  const proof = JSON.parse(blob)[1]
  const key = base64.decode(await native.biometric(slot(proof), '', title, cancel))
  try {
    if (key.length !== 32) throw Error()
    const session = { proof, key }
    return { session, profile: decodeProfile(blob, session) }
  } catch (error) {
    key.fill(0)
    throw error
  }
}

export async function requireAppLock(session: Session) {
  await native.deviceAccess(slot(session.proof), 'clear', '')
}
export async function allowDeviceAccess(session: Session, active: () => boolean) {
  if (!active()) throw Error()
  const id = slot(session.proof)
  try {
    await native.deviceAccess(id, 'store', base64.encode(session.key))
    if (!active()) throw Error()
    const check = await readDeviceAccess()
    if (!check) throw Error()
    check.session.key.fill(0)
    if (!active()) throw Error()
    await native.clearBio(id)
    if (!active()) throw Error()
  } catch (error) {
    await requireAppLock(session)
    throw error
  }
}
export async function readDeviceAccess() {
  const blob = await native.load()
  if (!blob) return
  const proof = JSON.parse(blob)[1]
  const value = await native.deviceAccess(slot(proof), 'read', '')
  if (!value) return
  const key = base64.decode(value)
  try {
    if (key.length !== 32) throw Error()
    const session = { proof, key }
    return { session, profile: decodeProfile(blob, session) }
  } catch (error) {
    key.fill(0)
    throw error
  }
}

export class ReusedPin extends Error {}
export class PinStorageUncertain extends Error {}
export class PinBioCancelled extends Error {}

export async function verifyCurrentPin(code: string, expected: Session) {
  const { session } = await unlock(code)
  try {
    if (session.proof !== expected.proof || !equalBytes(session.key, expected.key)) throw Error()
  } finally {
    session.key.fill(0)
  }
}

type AccessMode = 'pin' | 'bio' | 'device'
async function retire(proof: string) {
  const id = slot(proof)
  // The native layer refuses to retire the key referenced by the live file.
  await native.retirePin(id)
  await Promise.all([native.clearBio(id), native.deviceAccess(id, 'clear', '')])
}

// Caller has verified the current PIN and holds the exclusive profile write queue.
// A fresh native slot keeps every old unlock method usable until the atomic save.
export async function changePin(
  current: Session,
  code: string,
  confirmation: string,
  mode: AccessMode,
  active: () => boolean,
  title: string,
  cancel: string
) {
  function guard() {
    if (!active()) throw Error()
  }
  guard()
  if (!/^\d{6}$/.test(code) || code !== confirmation) throw Error()
  const before = await native.load()
  if (!before) throw Error()
  const profile = decodeProfile(before, current)
  const previous = base64.decode((await native.derive(code, current.proof)).key)
  try {
    guard()
    if (equalBytes(previous, current.key)) throw new ReusedPin()
  } finally {
    previous.fill(0)
  }
  const proof = await native.preparePin(current.proof)
  if (!proof || slot(proof) === slot(current.proof)) throw Error()
  let next: Session | undefined
  let attempted = false
  let committed = false
  try {
    guard()
    const derived = await native.derive(code, proof)
    next = { proof, key: base64.decode(derived.key) }
    guard()
    if (derived.proof !== proof || next.key.length !== 32) throw Error()
    const blob = encodeProfile(profile, next, await entropy())
    decodeProfile(blob, next)
    guard()
    if (mode === 'bio') {
      try {
        await configureBio(next, true, title, cancel)
      } catch {
        throw new PinBioCancelled()
      }
    } else if (mode === 'device') {
      const id = slot(proof)
      await native.deviceAccess(id, 'store', base64.encode(next.key))
      const check = base64.decode(await native.deviceAccess(id, 'read', ''))
      try {
        if (!equalBytes(check, next.key)) throw Error()
      } finally {
        check.fill(0)
      }
    }
    guard()
    if ((await native.load()) !== before) throw Error()
    guard()
    attempted = true
    // A bridge failure can occur after the native replacement completed.
    await native.save(blob).catch(() => false)
    const saved = await native.load().catch(() => null)
    if (saved === before) {
      attempted = false
      throw Error()
    }
    if (saved !== blob) throw new PinStorageUncertain()
    committed = true
    const cleaned = await retire(current.proof).then(
      () => true,
      () => false
    )
    return { session: next, profile, cleaned }
  } finally {
    if (!committed) {
      next?.key.fill(0)
      if (!attempted) await retire(proof).catch(() => {})
    }
  }
}

export async function copyMessage(text: string) {
  if (!text || text.length > 4096 || !(await native.copyMessage(text))) throw Error('Copy failed')
}

export async function copyAddress(account: string) {
  if (!isValidClassicAddress(account)) throw Error()
  await native.copyAddress(account)
}

export const runMLS: import('./epochs').Worker = async (q) => {
  const value = await native.mls(base64.encode(utf8.decode(JSON.stringify(q))))
  if (typeof value !== 'string') throw Error('MLS unavailable')
  return JSON.parse(utf8.encode(base64.decode(value)))
}

export const migration = {
  listenMove: () => native.listenMove(),
  stopMove: () => native.stopMove(),
  sendMove: (host: string, port: number, packet: string) => native.sendMove(host, port, packet),
  readMove: () => native.readMove(),
  backupDocument: (ciphertext: string) => native.backupDocument(ciphertext),
}
export async function scanCode(group = false) {
  if (Platform.OS === 'android') {
    const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA)
    if (status !== PermissionsAndroid.RESULTS.GRANTED) throw Error('Camera')
  }
  return group ? native.scanMLS() : native.scan()
}

export const scanMLS = () => scanCode(true)
export async function verifyBio(expected: Session, title: string, cancel: string) {
  const { session } = await unlockBio(title, cancel)
  try {
    if (session.proof !== expected.proof || !equalBytes(session.key, expected.key)) throw Error()
  } finally {
    session.key.fill(0)
  }
}
