import { NativeModules } from 'react-native'
import type { Stretch } from './vault'
import { base64, utf8 } from '@scure/base'
import { encodeProfile, decodeProfile, type Profile, type Session } from './core'

const native = NativeModules.XavuoDevice as {
  load(): Promise<string | null>
  save(data: string): Promise<boolean>
  vaultKey(value: string, context: string): Promise<string>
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
export const hasProfile = async () => (await native.load()) != null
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
