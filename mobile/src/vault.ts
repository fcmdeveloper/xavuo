import { base64, hex, utf8 } from '@scure/base'
import { gcm } from '@noble/ciphers/aes.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js'
import { concatBytes } from '@noble/hashes/utils.js'
import { validIcon } from './avatars.ts'
import type { Profile } from './core.ts'
import type { Entropy } from './envelope.ts'

export type Snapshot = { box: string; hash?: string; ledger?: number }
export type Vault = {
  id: string
  name: string
  protected: boolean
  wrapped: string
  records: Snapshot[]
  icon?: number
}
export type Content = {
  title: string
  body: string
  folder: string
  tags: string
  star: boolean
  archived: boolean
  deleted: boolean
}
export type Version = Content & { note: string; parents: string[]; time: number; id: string; entry: Snapshot }
export type Notebook = { note: string; versions: Version[]; heads: Version[] }
// A transaction awaiting consensus must never mark the current note as backed up.
export function backed(x: Snapshot) {
  return !!x.hash && /^[A-F0-9]{64}$/.test(x.hash) && Number.isSafeInteger(x.ledger) && x.ledger! > 0
}
export function noteStatus(book: Notebook, vault: string, job?: Profile['vaultJob']) {
  if (book.heads.every((x) => backed(x.entry))) return 'noteOnChain'
  if (job?.vault === vault && book.heads.some((x) => x.id === job.record)) return 'pending'
  if (book.versions.some((x) => backed(x.entry))) return book.heads.length > 1 ? 'notePartial' : 'noteOlder'
  return 'noteLocal'
}
export const blankNote: Content = {
  title: '',
  body: '',
  folder: '',
  tags: '',
  star: false,
  archived: false,
  deleted: false,
}
export const memoLimit = 1019
const bytes = utf8.decode
const context = (p: Profile, label: string) =>
  bytes(
    (p.mainnet ? 'XAVUO/mainnet/v2/vault/' : 'XAVUO/testnet/v2/vault/') +
      p.account +
      '/' +
      p.pin +
      '/' +
      label
  )
const check = (valid: unknown) => {
  if (!valid) throw Error('Vault')
}
const idPattern = /^[a-f0-9]{32}$/
export const ref = (entry: Snapshot) => hex.encode(sha256(base64.decode(entry.box)).subarray(0, 16))
export async function randomId(entropy: Entropy) {
  const random = await entropy()
  try {
    check(random.length === 48)
    return hex.encode(random.subarray(0, 16))
  } finally {
    random.fill(0)
  }
}
function root(p: Profile, label: string) {
  if (!p.keys) throw Error('Missing keys')
  const material = base64.decode(p.keys.box)
  try {
    return hkdf(sha256, material, undefined, context(p, label), 32)
  } finally {
    material.fill(0)
  }
}
export type Stretch = (password: string, salt: Uint8Array) => Promise<Uint8Array>
// Portable reference for offline tools. Mobile passes a native implementation.
const portableStretch: Stretch = async (password, salt) => {
  const secret = bytes(password)
  try {
    return await pbkdf2Async(sha256, secret, salt, { c: 600000, dkLen: 32, asyncTick: 8 })
  } finally {
    secret.fill(0)
  }
}
async function wrapping(p: Profile, id: string, password: string, stretch: Stretch) {
  const key = root(p, 'wrap/' + id)
  if (!password) return key
  let stretched: Uint8Array | undefined
  try {
    stretched = await stretch(password, context(p, 'password/' + id))
    check(stretched.length === 32)
    return hkdf(sha256, key, stretched, context(p, 'protected/' + id), 32)
  } finally {
    key.fill(0)
    stretched?.fill(0)
  }
}
async function encrypt(key: Uint8Array, clear: Uint8Array, aad: Uint8Array, entropy: Entropy) {
  const random = await entropy()
  try {
    check(random.length === 48)
    const iv = random.subarray(0, 12)
    return concatBytes(iv, gcm(key, iv, aad).encrypt(clear))
  } finally {
    random.fill(0)
  }
}
function decrypt(key: Uint8Array, data: Uint8Array, aad: Uint8Array) {
  check(data.length >= 28)
  return gcm(key, data.subarray(0, 12), aad).decrypt(data.subarray(12))
}
// Bind a local epoch archive to the restored identity and one space. No live MLS state.
export async function wrapEpoch(p: Profile, id: string, data: string, entropy: Entropy) {
  const label = 'mls-archive/v1/' + id,
    key = root(p, label),
    plain = bytes(data)
  try {
    return base64.encode(await encrypt(key, plain, context(p, label), entropy))
  } finally {
    key.fill(0)
    plain.fill(0)
  }
}
export function unwrapEpoch(p: Profile, id: string, box: string) {
  const label = 'mls-archive/v1/' + id,
    key = root(p, label)
  try {
    const plain = decrypt(key, base64.decode(box), context(p, label))
    try {
      return utf8.encode(plain)
    } finally {
      plain.fill(0)
    }
  } finally {
    key.fill(0)
  }
}
const vaultAAD = (p: Profile, v: Pick<Vault, 'id' | 'name' | 'protected'>) =>
  context(p, JSON.stringify([v.id, v.name, v.protected]))
export async function createVault(
  p: Profile,
  name: string,
  password: string,
  entropy: Entropy
): Promise<Vault> {
  const { vault, key } = await createOpenVault(p, name, password, entropy, portableStretch)
  key.fill(0)
  return vault
}

export async function createOpenVault(
  p: Profile,
  name: string,
  password: string,
  entropy: Entropy,
  stretch: Stretch
): Promise<{ vault: Vault; key: Uint8Array }> {
  const id = await randomId(entropy)
  name = name.trim()
  check(name && name.length <= 48 && (!password || (password.trim().length >= 12 && password.length <= 128)))
  const v = { id, name, protected: !!password }
  const key = await wrapping(p, id, password, stretch)
  try {
    const seed = await entropy()
    try {
      check(seed.length === 48)
      const wrapped = base64.encode(await encrypt(key, seed.subarray(0, 32), vaultAAD(p, v), entropy))
      return { vault: { ...v, wrapped, records: [] }, key: new Uint8Array(seed.subarray(0, 32)) }
    } finally {
      seed.fill(0)
    }
  } finally {
    key.fill(0)
  }
}
export async function openVault(p: Profile, v: Vault, password: string, stretch: Stretch = portableStretch) {
  check(!!password === v.protected)
  const key = await wrapping(p, v.id, password, stretch)
  try {
    const unlocked = decrypt(key, base64.decode(v.wrapped), vaultAAD(p, v))
    check(unlocked.length === 32)
    return unlocked
  } finally {
    key.fill(0)
  }
}
const fields = (x: Content) => [x.title, x.body, x.folder, x.tags, x.star, x.archived, x.deleted]
export const equalNote = (a: Content, b: Content) => JSON.stringify(fields(a)) === JSON.stringify(fields(b))
function validate(x: Content, note: string, parents: string[], time: number) {
  check(
    typeof note === 'string' &&
      idPattern.test(note) &&
      Array.isArray(parents) &&
      parents.every((id) => typeof id === 'string' && idPattern.test(id))
  )
  check(Number.isSafeInteger(time) && time > 0)
  for (const [i, s] of [x.title, x.body, x.folder, x.tags].entries())
    check(typeof s === 'string' && s.length <= [80, 5000, 120, 160][i])
  check([x.star, x.archived, x.deleted].every((b) => typeof b === 'boolean'))
}
export function readVersions(p: Profile, v: Vault, key: Uint8Array): Notebook[] {
  const groups = new Map<string, Version[]>()
  for (const entry of v.records) {
    const clear = decrypt(key, base64.decode(entry.box), context(p, 'note/' + v.id))
    try {
      const [note, parents, time, title, body, folder, tags, star, archived, deleted] = JSON.parse(
        utf8.encode(clear)
      )
      const version = {
        note,
        parents,
        time,
        title,
        body,
        folder,
        tags,
        star,
        archived,
        deleted,
        id: ref(entry),
        entry,
      }
      validate(version, note, parents, time)
      if (!groups.has(note)) groups.set(note, [])
      groups.get(note)!.push(version)
    } finally {
      clear.fill(0)
    }
  }
  return Array.from(groups, ([note, versions]) => {
    const parents = new Set(versions.flatMap((x) => x.parents))
    versions.sort((a, b) => b.time - a.time || b.id.localeCompare(a.id))
    const heads = versions.filter((x) => !parents.has(x.id))
    check(heads.length)
    return { note, versions, heads }
  }).sort((a, b) => Number(b.heads[0].star) - Number(a.heads[0].star) || b.heads[0].time - a.heads[0].time)
}
export function folderPath(value: string) {
  return value
    .split('/')
    .map((x) => x.trim())
    .filter(Boolean)
    .join(' / ')
}
export function folders(items: Notebook[]) {
  const paths = new Set<string>()
  for (const book of items)
    for (const x of book.heads) {
      const parts = folderPath(x.folder).split(' / ')
      for (let i = 1; parts[0] && i <= parts.length; i++) paths.add(parts.slice(0, i).join(' / '))
    }
  return [...paths].sort((a, b) => a.localeCompare(b))
}
export function filterNotes(
  items: Notebook[],
  query: string,
  mode: 'all' | 'star' | 'archived' | 'deleted',
  folder = ''
) {
  const q = query.trim().toLowerCase()
  return items.filter(({ heads }) =>
    heads.some((x) => {
      if (folder && !(folderPath(x.folder) + ' / ').startsWith(folder + ' / ')) return false
      if (mode === 'deleted' ? !x.deleted : x.deleted) return false
      if (mode !== 'deleted' && (mode === 'archived') !== x.archived) return false
      if (mode === 'star' && !x.star) return false
      return [x.title, x.body, x.folder, x.tags].some((field) => field.toLowerCase().includes(q))
    })
  )
}
// Include the closest published ancestors even when intermediate drafts never leave this device.
export async function append(
  p: Profile,
  v: Vault,
  key: Uint8Array,
  note: string,
  x: Content,
  bases: string[],
  entropy: Entropy,
  time = Date.now()
): Promise<Vault> {
  const book = readVersions(p, v, key).find((item) => item.note === note)
  const heads = book?.heads ?? []
  check(
    heads.length === bases.length &&
      new Set(bases).size === bases.length &&
      heads.every((h) => bases.includes(h.id))
  )
  if (heads.length === 1 && equalNote(heads[0], x)) return v
  const versions = new Map(book?.versions.map((a) => [a.id, a]))
  const parents = new Set(bases),
    seen = new Set<string>(),
    todo = [...bases]
  while (todo.length) {
    const id = todo.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    const prior = versions.get(id)
    if (p.vaultJob?.record === id) parents.add(id)
    if (!prior || prior.entry.hash) parents.add(id)
    else todo.push(...prior.parents)
  }
  validate(x, note, [...parents], time)
  const data = bytes(JSON.stringify([note, [...parents], time, ...fields(x)]))
  try {
    const box = base64.encode(await encrypt(key, data, context(p, 'note/' + v.id), entropy))
    return { ...v, records: [...v.records, { box }] }
  } finally {
    data.fill(0)
  }
}
// Appearance belongs to the encrypted profile. It never changes key wrapping or note versions.
export function styleVault(v: Vault, icon: number): Vault {
  check(validIcon(icon))
  return { ...v, icon }
}
export function putVault(p: Profile, v: Vault): Profile {
  const vaults = p.vaults ?? []
  return {
    ...p,
    vaults: vaults.some((a) => a.id === v.id) ? vaults.map((a) => (a.id === v.id ? v : a)) : [...vaults, v],
  }
}
export async function migrate(p: Profile, v: Vault, key: Uint8Array, entropy: Entropy) {
  check(!v.records.length)
  for (const item of p.notes)
    v = await append(
      p,
      v,
      key,
      await randomId(entropy),
      { ...blankNote, title: item.title, body: item.body },
      [],
      entropy
    )
  return { ...putVault(p, v), notes: [] }
}
const prefix = bytes('XV05')
export function packedSize(v: Vault, records: Snapshot[]) {
  return 32 + bytes(JSON.stringify([v.id, v.name, v.protected, v.wrapped, records.map((r) => r.box)])).length
}
export async function pack(
  p: Profile,
  v: Vault,
  records: Snapshot[],
  entropy: Entropy,
  destination: 'memo' | 'backup' = 'memo'
) {
  // Only device exports carry the optional suffix. XV05 ledger frames retain their full note budget.
  const style = destination === 'backup' && v.icon !== undefined ? [v.icon] : []
  const key = root(p, 'archive')
  const data = bytes(
    JSON.stringify([v.id, v.name, v.protected, v.wrapped, records.map((r) => r.box), ...style])
  )
  try {
    return concatBytes(prefix, await encrypt(key, data, context(p, 'XV05'), entropy))
  } finally {
    key.fill(0)
    data.fill(0)
  }
}
export function unpack(p: Profile, frame: Uint8Array): Vault {
  check(frame.length <= 1048576 && utf8.encode(frame.subarray(0, 4)) === 'XV05')
  const key = root(p, 'archive')
  try {
    const plain = decrypt(key, frame.subarray(4), context(p, 'XV05'))
    try {
      const [id, name, locked, wrapped, boxes, icon] = JSON.parse(utf8.encode(plain))
      check(
        typeof id === 'string' &&
          idPattern.test(id) &&
          typeof name === 'string' &&
          !!name.trim() &&
          name.length <= 48 &&
          typeof locked === 'boolean'
      )
      check(typeof wrapped === 'string' && base64.decode(wrapped).length === 60 && Array.isArray(boxes))
      const records = boxes.map((box: unknown) => {
        if (typeof box !== 'string' || base64.decode(box).length < 28) throw Error('Record')
        return { box }
      })
      const vault = { id, name, protected: locked, wrapped, records }
      return icon === undefined ? vault : styleVault(vault, icon)
    } finally {
      plain.fill(0)
    }
  } finally {
    key.fill(0)
  }
}
export function integrate(p: Profile, v: Vault): Profile {
  const existing = p.vaults?.find((x) => x.id === v.id)
  if (existing)
    check(existing.wrapped === v.wrapped && existing.protected === v.protected && existing.name === v.name)
  const records = new Map((existing?.records ?? []).map((r) => [ref(r), r]))
  for (const item of v.records) {
    const id = ref(item),
      previous = records.get(id)
    if (previous) check(previous.box === item.box)
    if (!previous || (!previous.hash && item.hash)) records.set(id, item)
  }
  return putVault(p, { ...(existing ?? v), records: [...records.values()] })
}
export function exportText(data: Uint8Array) {
  return 'xavuo-tn-v5.' + base64.encode(data)
}
export function importText(p: Profile, text: string) {
  const input = text.trim()
  check(input.length <= 1400000 && input.startsWith('xavuo-tn-v5.'))
  return integrate(p, unpack(p, base64.decode(input.slice('xavuo-tn-v5.'.length))))
}
