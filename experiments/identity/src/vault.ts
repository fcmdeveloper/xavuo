import { closeSync, lstatSync, openSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { argon2idAsync } from '@noble/hashes/argon2.js'
import { CompactEncrypt, compactDecrypt } from 'jose'
import { cacheMaterial, fingerprint, restoreIdentity, verifyCard, type Backup, type Card } from './identity.ts'
import { openMessage, seal } from './messages.ts'

const header = { alg: 'dir', enc: 'A256GCM', typ: 'XAVUO-testnet-cache-v2' }
const maxSnapshot = 1024 * 1024
type Message = { id: string, from: string, to: string, text: string }
type State = { owner: string, name: string, contacts: Card[], messages: Message[] }

async function localKey(backup: Backup, salt: Uint8Array) {
  const material = await cacheMaterial(backup)
  try {
    const bytes = await argon2idAsync(material, salt, { m: 65536, p: 4, t: 3, dkLen: 32, version: 19 })
    try {
      return await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
    } finally {
      bytes.fill(0)
    }
  } finally {
    material.fill(0)
  }
}

async function encrypt(state: State, key: CryptoKey) {
  const bytes = Buffer.from(JSON.stringify(state))
  try {
    const blob = await new CompactEncrypt(bytes).setProtectedHeader(header).encrypt(key)
    if (blob.length > maxSnapshot) throw new Error('Cache full')
    return blob
  } finally {
    bytes.fill(0)
  }
}

async function decrypt(blob: string, key: CryptoKey, owner: string): Promise<State> {
  try {
    const { plaintext, protectedHeader } = await compactDecrypt(blob, key, {
      keyManagementAlgorithms: [header.alg], contentEncryptionAlgorithms: [header.enc],
    })
    try {
      const state = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext))
      if (protectedHeader.typ !== header.typ || state.owner !== owner) throw new Error()
      return state
    } finally {
      plaintext.fill(0)
    }
  } catch {
    throw new Error('Cannot unlock cache')
  }
}

// One private file per profile. Explicit creation prevents silent resets on a bad backup.
export async function unlock(path: string, backup: Backup, create?: { name: string }) {
  if (create) {
    if (!create.name.trim() || Buffer.byteLength(create.name) > 128) throw new Error('Invalid name')
    closeSync(openSync(path, 'wx', 0o600))
  }
  const stat = lstatSync(path)
  if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw new Error('Expected a private regular file')
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY; PRAGMA synchronous=FULL;')
    if (create) db.exec(`CREATE TABLE vault(
      id INTEGER PRIMARY KEY CHECK(id=1), salt BLOB NOT NULL CHECK(length(salt)=16), blob TEXT NOT NULL
    ) STRICT`)
    const row = create ? undefined : db.prepare(
      'SELECT salt, blob FROM vault WHERE id=1 AND length(salt)=16 AND length(blob)<=?'
    ).get(maxSnapshot)
    if (!create && (!(row?.salt instanceof Uint8Array) || typeof row.blob !== 'string')) throw new Error('Invalid cache')
    const salt = (row?.salt as Uint8Array | undefined) ?? randomBytes(16)
    const key = await localKey(backup, salt)
    const identity = await restoreIdentity(backup)
    const owner = fingerprint(identity.card)
    const initial = create
      ? await encrypt({ owner, name: create.name, contacts: [], messages: [] }, key)
      : row!.blob as string
    const state = await decrypt(initial, key, owner)
    if (create) db.prepare('INSERT INTO vault VALUES (1,?,?)').run(salt, initial)
    return session(db, { key, identity, state, blob: initial })
  } catch (error) {
    db.close()
    throw error
  }
}

type Session = { key: CryptoKey, identity: Awaited<ReturnType<typeof restoreIdentity>>, state: State, blob: string }

function session(db: DatabaseSync, current: Session | undefined) {
  // Absolute lifetime. Also check on access after sleep or a stalled event loop.
  const lifetime = 5 * 60 * 1000
  const deadline = Date.now() + lifetime
  const timeout = setTimeout(lock, lifetime).unref()
  function lock() {
    clearTimeout(timeout)
    if (current) db.close()
    current = undefined
  }
  function active() {
    if (Date.now() >= deadline) lock()
    if (!current) throw new Error('Locked')
    return current
  }
  function peer(account: string) {
    const card = active().state.contacts.find(c => c.account === account)
    if (!card) throw new Error('Unknown contact')
    return { card, pin: fingerprint(card) }
  }
  async function save(before: Session, state: State) {
    const blob = await encrypt(state, before.key)
    if (before !== active() || db.prepare('UPDATE vault SET blob=? WHERE id=1 AND blob=?')
      .run(blob, before.blob).changes !== 1) throw new Error('Concurrent update')
    current = { ...before, blob, state }
  }
  return {
    get card() { return active().identity.card },
    snapshot() { return structuredClone(active().state) },
    async trust(input: Card, pin: string) {
      const before = active()
      const card = verifyCard(input, pin)
      if (card.account === before.identity.card.account || before.state.contacts.some(c => c.account === card.account)) {
        throw new Error('Account already registered')
      }
      await save(before, { ...before.state, contacts: [...before.state.contacts, card] })
    },
    async compose(to: string, text: string) {
      const frames = await seal(active().identity, peer(to), text)
      active()
      return frames
    },
    async ingest(from: string, to: string, frames: Buffer[]) {
      const before = active()
      const contact = peer(from === before.identity.card.account ? to : from)
      const message = await openMessage(before.identity, contact, { from, to }, frames)
      const { messages } = before.state
      if (messages.some(m => m.from === from && m.id === message.id)) throw new Error('Duplicate message')
      await save(before, { ...before.state, messages: [...messages, { from, to, ...message }] })
    },
    lock,
  }
}
