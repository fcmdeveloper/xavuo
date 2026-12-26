import { validIcon } from './avatars.ts'
import { base64, base64urlnopad as url, utf8, hex } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { aeskw, gcm } from '@noble/ciphers/aes.js'
import { x25519 } from '@noble/curves/ed25519.js'
import { deriveAddress, deriveKeypair, generateSeed } from 'ripple-keypairs'
import { isValidClassicAddress } from 'ripple-address-codec'
import { identify, financialKey, type Profile, type Keys, type Words } from './core.ts'
import { walletId, realm, wallets, privateMode } from './realms.ts'
import { fingerprint, mine, wrapKey, type Entropy } from './envelope.ts'
import { validPersona, conversations } from './social.ts'
import { directory } from './groups.ts'
import type { Stretch } from './vault.ts'
import { watchAddress } from './nftWatch.ts'

const bytes = utf8.decode
export const limit = 1600000
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid transfer')
}
function parse(raw: string) {
  check(raw.length <= limit)
  return JSON.parse(raw, (k, v) => {
    check(!['__proto__', 'constructor', 'prototype'].includes(k))
    return v
  })
}
function decode(s: string, n?: number) {
  check(typeof s === 'string' && s.length <= limit)
  const b = url.decode(s)
  check((n === undefined || b.length === n) && url.encode(b) === s)
  return b
}
export class PendingTransfer extends Error {}
export class MissingIdentity extends Error {}
export class TransferSize extends Error {}
export class UnsupportedNetwork extends Error {}
export class WrongIdentity extends Error {}
export type Entry = {
  account: string
  pin: string
  mainnet?: true
  recovery?: Profile['recovery']
  keys?: Keys
  fundsKey?: string
  iv: string
  data: string
}
export type Bundle = {
  version: 1
  settings: string
  withKeys: boolean
  entries: Entry[]
  watch: NonNullable<Profile['nftWatch']>
}
const header = 'XAVUO/recovery/1'
function binding(entry: Pick<Entry, 'account' | 'pin' | 'mainnet' | 'recovery'>) {
  return bytes(
    header +
      '/' +
      realm(entry) +
      '/' +
      entry.account +
      '/' +
      entry.pin +
      (entry.recovery ? '/' + entry.recovery : '')
  )
}
function dataKey(p: Pick<Profile, 'keys' | 'fundsKey' | 'recovery'>, aad: Uint8Array) {
  // Financial-only copies have no messaging key or messaging data. Their
  // authenticated header is disjoint from full and historical copies.
  const box = base64.decode(p.recovery === 'funds' ? p.fundsKey! : p.keys!.box)
  try {
    return hkdf(sha256, box, undefined, aad, 32)
  } finally {
    box.fill(0)
  }
}
function verifyIdentity(p: Profile) {
  if (p.recovery === 'funds') {
    check(!p.keys && !p.pin && typeof p.fundsKey === 'string')
  } else {
    check(
      !p.fundsKey &&
        p.keys &&
        typeof p.keys.transport === 'string' &&
        typeof p.keys.sign === 'string' &&
        typeof p.keys.box === 'string'
    )
    mine(p)
  }
  const seed = base64.decode(financialKey(p)!)
  try {
    check(seed.length === 16)
    const pair = deriveKeypair(generateSeed({ entropy: seed, algorithm: 'ed25519' }))
    check(deriveAddress(pair.publicKey) === p.account)
  } finally {
    seed.fill(0)
  }
}
// Allowlist portable data. No device PIN, unlock slots, signed jobs, or live MLS sender state.
function checkScope(p: Profile) {
  if (p.recovery === 'funds') {
    check(
      !p.rooms &&
        !p.persona &&
        !p.peers?.length &&
        !p.letters?.length &&
        !p.spaces?.length &&
        !p.vaults?.length &&
        !p.requests?.length &&
        !p.messages.length &&
        !p.contacts.length &&
        !p.groups.length &&
        !p.notes.length
    )
  }
}
function portable(p: Profile) {
  checkScope(p)
  const rooms =
    p.rooms &&
    Object.fromEntries(
      Object.entries(p.rooms)
        .filter(([, r]) => r.history)
        .map(([id, r]) => [id, { history: r.history }])
    )
  const {
    messages,
    groups,
    notes,
    contacts,
    persona,
    listening,
    requests,
    ignored,
    hiddenMessages,
    hiddenPeers,
    blocked,
    peers,
    letters,
    unread,
    groupUnread,
    spaces,
    vaults,
    nftWatch,
    walletColor,
    chatStyle,
    idleMinutes,
    alerts,
  } = p
  return {
    messages,
    groups,
    notes,
    contacts,
    persona,
    listening,
    requests,
    ignored,
    hiddenMessages,
    hiddenPeers,
    blocked,
    peers,
    letters,
    unread,
    groupUnread,
    spaces,
    vaults,
    nftWatch,
    walletColor,
    chatStyle,
    idleMinutes,
    rooms,
    alerts: alerts ? { tone: alerts.tone, sound: alerts.sound } : undefined,
  }
}
export async function snapshot(p: Profile, settings: string, withKeys: boolean, random: Entropy) {
  const all = [p, ...(p.otherWallets ?? [])],
    entries: Entry[] = []
  const watch = all.filter((w) => !w.account).flatMap((w) => w.nftWatch ?? [])
  for (const w of wallets(p)) {
    if (w.paymentJob || w.pending || w.trustJob || w.publicJob || w.vaultJob || w.groupQueue?.length)
      throw new PendingTransfer()
    if (!financialKey(w)) throw new MissingIdentity()
    verifyIdentity(w)
    const keys = w.keys
    const aad = binding(w),
      iv = (await random()).slice(0, 12)
    const key = dataKey(w, aad),
      data = bytes(JSON.stringify(portable(w)))
    try {
      entries.push({
        account: w.account,
        pin: w.pin,
        ...(w.mainnet ? { mainnet: true as const } : {}),
        ...(w.recovery ? { recovery: w.recovery } : {}),
        ...(withKeys
          ? keys
            ? { keys: { transport: keys.transport, sign: keys.sign, box: keys.box } }
            : { fundsKey: w.fundsKey }
          : {}),
        iv: url.encode(iv),
        data: url.encode(gcm(key, iv, aad).encrypt(data)),
      })
    } finally {
      data.fill(0)
      key.fill(0)
    }
  }
  const bundle: Bundle = { version: 1, entries, settings, withKeys, watch }
  const raw = JSON.stringify(bundle)
  if (raw.length > 1199000) throw new TransferSize()
  readBundle(raw)
  return raw
}
export function readBundle(raw: string): Bundle {
  const b: Bundle = parse(raw)
  check(
    b?.version === 1 &&
      typeof b.withKeys === 'boolean' &&
      typeof b.settings === 'string' &&
      /^[012][012][01][01]$/.test(b.settings)
  )
  check(Array.isArray(b.entries) && b.entries.length && Array.isArray(b.watch))
  const ids = new Set<string>()
  for (const e of b.entries) {
    check(
      (e.mainnet === undefined || e.mainnet === true) &&
        isValidClassicAddress(e.account) &&
        (e.recovery === undefined || e.recovery === 'split' || e.recovery === 'funds') &&
        (e.recovery === 'funds'
          ? e.pin === '' && e.keys === undefined
          : /^[0-9a-f]{64}$/.test(e.pin) && e.fundsKey === undefined)
    )
    if (e.mainnet && !privateMode) throw new UnsupportedNetwork()
    check(!ids.has(realm(e) + '.' + e.account) && !!(e.keys || e.fundsKey) === b.withKeys)
    ids.add(realm(e) + '.' + e.account)
    decode(e.iv, 12)
    check(typeof e.data === 'string' && e.data.length > 21)
  }
  for (const w of b.watch) watchAddress(w.network, w.address)
  return b
}
export function additions(b: Bundle, p?: Profile) {
  const seen = new Set(p ? wallets(p).map(walletId) : [])
  return b.entries.filter((e) => !seen.has(realm(e) + '.' + e.account))
}
export async function restoreEntry(e: Entry, words?: Words): Promise<Profile> {
  if (e.mainnet && !privateMode) throw new UnsupportedNetwork()
  let keys = e.keys,
    fundsKey = e.fundsKey
  if (!keys && !fundsKey) {
    if (!words) throw new MissingIdentity()
    const origin = await identify(words, !!e.mainnet, e.recovery ?? 'legacy')
    if (origin.account !== e.account || origin.pin !== e.pin) throw new WrongIdentity()
    keys = origin.keys
    fundsKey = origin.fundsKey
  }
  check(e.recovery === 'funds' ? !keys && fundsKey : keys && !fundsKey)
  const base = {
    account: e.account,
    pin: e.pin,
    ...(e.mainnet ? { mainnet: true as const } : {}),
    ...(e.recovery ? { recovery: e.recovery } : {}),
    ...(keys ? { keys: { transport: keys.transport, sign: keys.sign, box: keys.box } } : { fundsKey }),
  }
  verifyIdentity({ ...base, messages: [], groups: [], notes: [], contacts: [] })
  const aad = binding(e),
    key = dataKey(base, aad)
  try {
    const plain = gcm(key, decode(e.iv, 12), aad).decrypt(decode(e.data))
    try {
      const p: Profile = { ...portable(parse(utf8.encode(plain))), ...base }
      checkScope(p)
      for (const list of [p.notes, p.messages, p.groups, p.contacts])
        check(
          Array.isArray(list) && list.every((x) => typeof x.title === 'string' && typeof x.body === 'string')
        )
      for (const field of [
        p.letters,
        p.peers,
        p.spaces,
        p.vaults,
        p.requests,
        p.hiddenMessages,
        p.hiddenPeers,
        p.blocked,
        p.unread,
        p.groupUnread,
        p.nftWatch,
      ])
        check(field === undefined || Array.isArray(field))
      if (p.persona) check(validPersona(p.persona))
      for (const peer of p.peers ?? [])
        check(realm(peer.card) === realm(p) && fingerprint(peer.card) === peer.pin)
      for (const w of p.nftWatch ?? []) watchAddress(w.network, w.address)
      for (const v of p.vaults ?? [])
        check(
          typeof v.name === 'string' &&
            Array.isArray(v.records) &&
            typeof v.wrapped === 'string' &&
            (v.icon === undefined || validIcon(v.icon))
        )
      for (const letter of p.letters ?? [])
        check(typeof letter.text === 'string' && (letter.from === p.account || letter.to === p.account))
      conversations(p)
      directory(p)
      return p
    } finally {
      plain.fill(0)
    }
  } finally {
    key.fill(0)
  }
}
export function combine(existing: Profile | undefined, items: Profile[], watch: Bundle['watch']) {
  const local = existing ? [existing, ...(existing.otherWallets ?? [])] : []
  const seen = new Set(local.map(walletId))
  const fresh = items.filter((w) => !seen.has(walletId(w)))
  check(fresh.length > 0)
  for (const w of fresh) {
    check(!w.otherWallets && !seen.has(walletId(w)))
    seen.add(walletId(w))
  }
  const merged = [...local, ...fresh]
  for (const n of ['Testnet', 'Mainnet'] as const) {
    const list = watch.filter((w) => w.network === n)
    if (list.length && !merged.some((w) => realm(w) === n))
      merged.push({
        ...(n === 'Mainnet' ? { mainnet: true as const } : {}),
        account: '',
        pin: '',
        contacts: [],
        groups: [],
        notes: [],
        messages: [],
        nftWatch: list,
      })
  }
  // If the destination currently shows an empty network, keep its watched addresses.
  for (const empty of merged.filter((w) => !w.account)) {
    const w = fresh.find((a) => realm(a) === realm(empty))
    if (w) {
      const i = merged.indexOf(empty)
      merged.splice(merged.indexOf(w), 1)
      merged[i] = {
        ...w,
        nftWatch: [...(empty.nftWatch ?? []), ...(w.nftWatch ?? [])].filter(
          (v, k, a) => a.findIndex((x) => x.address === v.address && x.network === v.network) === k
        ),
      }
    }
  }
  const result = { ...merged[0], otherWallets: merged.slice(1) }
  if (bytes(JSON.stringify(result)).length > 785900) throw new TransferSize()
  return result
}

export function goodPassword(value: string) {
  return (
    value.length >= 16 &&
    value.length <= 128 &&
    !value.includes('\0') &&
    value.trim() === value &&
    new Set(value).size >= 6
  )
}
const filePrefix = 'XAVUO-BACKUP-1'
export async function encryptFile(raw: string, password: string, random: Entropy, stretch: Stretch) {
  check(goodPassword(password))
  const r = await random(),
    salt = r.slice(0, 32),
    iv = r.slice(32, 44)
  r.fill(0)
  const label = [filePrefix, url.encode(salt), url.encode(iv)].join('.')
  const key = await stretch(password, salt)
  const plain = bytes(raw)
  try {
    check(key.length === 32 && iv.length === 12)
    const file = label + '.' + url.encode(gcm(key, iv, bytes(label)).encrypt(plain))
    if (file.length > limit) throw new TransferSize()
    return file
  } finally {
    key.fill(0)
    plain.fill(0)
  }
}
export async function decryptFile(file: string, password: string, stretch: Stretch) {
  check(goodPassword(password) && file.length <= limit)
  const [prefix, s, v, data, ...extra] = file.split('.')
  check(prefix === filePrefix && !extra.length)
  const salt = decode(s, 32),
    iv = decode(v, 12),
    cipher = decode(data)
  const key = await stretch(password, salt)
  try {
    check(key.length === 32)
    const plain = gcm(key, iv, bytes([prefix, s, v].join('.'))).decrypt(cipher)
    try {
      return readBundle(utf8.encode(plain))
    } finally {
      plain.fill(0)
    }
  } finally {
    key.fill(0)
  }
}

// One-use local invite. The QR carries the receiver's ephemeral public key, never a decryption key.
export const lifetime = 180000
export function parseInvite(code: string, now = Date.now()) {
  check(typeof code === 'string' && code.length < 150)
  const [prefix, host, port, until, pub, ...extra] = code.split('|')
  check(
    prefix === 'XVMOVE1' &&
      !extra.length &&
      /^\d{13}$/.test(until) &&
      Number(until) > now &&
      Number(until) <= now + lifetime + 30000
  )
  check(/^\d{5}$/.test(port) && Number(port) >= 10240 && Number(port) <= 65535)
  const octets = host.split('.').map(Number)
  check(
    octets.length === 4 &&
      octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
      octets.join('.') === host
  )
  const [a, b] = octets
  check(a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31))
  return { host, port: Number(port), until: Number(until), pub: decode(pub, 32) }
}
export function comparison(text: string) {
  const value = hex
    .encode(sha256(bytes(text)))
    .slice(0, 12)
    .toUpperCase()
  return [value.slice(0, 4), value.slice(4, 8), value.slice(8)].join(' ')
}
export async function invite(host: string, port: number, random: Entropy, now = Date.now()) {
  const buffer = await random()
  const secret = buffer.slice(0, 32)
  buffer.fill(0)
  const code = ['XVMOVE1', host, port, now + lifetime, url.encode(x25519.getPublicKey(secret))].join('|')
  parseInvite(code, now)
  return { secret, code }
}
// Compact JWE, RFC 7516 / 7518 / 8037. Bind the full invite in the protected header.
function protectedHeader(code: string, x: string) {
  return url.encode(
    bytes(
      JSON.stringify({
        alg: 'ECDH-ES+A256KW',
        enc: 'A256GCM',
        epk: { kty: 'OKP', crv: 'X25519', x },
        kid: url.encode(sha256(bytes(code))),
      })
    )
  )
}
export async function sealTransfer(raw: string, code: string, random: Entropy, now = Date.now()) {
  const { pub } = parseInvite(code, now)
  const pair = await random(),
    material = await random()
  try {
    check(pair.length === 48 && material.length === 48)
    const eph = pair.subarray(0, 32),
      iv = material.subarray(32, 44),
      cek = material.subarray(0, 32)
    const h = protectedHeader(code, url.encode(x25519.getPublicKey(eph)))
    const kek = wrapKey(eph, pub),
      plain = bytes(raw)
    try {
      const encrypted = gcm(cek, iv, bytes(h)).encrypt(plain)
      const packet = [
        h,
        url.encode(aeskw(kek).encrypt(cek)),
        url.encode(iv),
        url.encode(encrypted.subarray(0, -16)),
        url.encode(encrypted.subarray(-16)),
      ].join('.')
      if (packet.length > limit) throw new TransferSize()
      return packet
    } finally {
      kek.fill(0)
      plain.fill(0)
    }
  } finally {
    pair.fill(0)
    material.fill(0)
  }
}
export function receiveTransfer(
  packet: string,
  session: { code: string; secret: Uint8Array },
  now = Date.now()
) {
  const { code, secret } = session
  try {
    check(packet.length <= limit && secret.some((b) => b !== 0))
    check(url.encode(x25519.getPublicKey(secret)) === url.encode(parseInvite(code, now).pub))
    const [h, w, v, c, t, ...extra] = packet.split('.')
    check(!extra.length && h.length < 512)
    const x = parse(utf8.encode(decode(h))).epk.x
    check(h === protectedHeader(code, x))
    const kek = wrapKey(secret, decode(x, 32))
    try {
      const cek = aeskw(kek).decrypt(decode(w, 40))
      try {
        const data = decode(c),
          both = new Uint8Array(data.length + 16)
        both.set(data)
        both.set(decode(t, 16), data.length)
        const plain = gcm(cek, decode(v, 12), bytes(h)).decrypt(both)
        try {
          return readBundle(utf8.encode(plain))
        } finally {
          plain.fill(0)
        }
      } finally {
        cek.fill(0)
      }
    } finally {
      kek.fill(0)
    }
  } finally {
    secret.fill(0)
  }
}
