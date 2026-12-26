import { createHash, randomBytes } from 'node:crypto'
import { argon2idAsync } from '@noble/hashes/argon2.js'
import { CompactEncrypt, compactDecrypt } from 'jose'
import { assemble, split } from '../../xrpl-transport/src/frames.ts'
import { epochIdentity, fingerprint, publicBytes, recoveryMaterial, verifyCard,
  type Backup, type Card, type Identity } from './identity.ts'
import { openMessage, type Peer } from './messages.ts'

type Transition = { next: Card, epoch: number, previous: string, signature: string }
type Pinned = { card: Card, epoch: number }
function statement(change: Omit<Transition, 'signature'>) {
  return Buffer.from(JSON.stringify(['XAVUO/testnet/v3/rotate', change.epoch, change.previous, fingerprint(change.next)]))
}

// Require continuity AND a separately checked new pin. Do not auto-accept a ledger announcement.
export async function advance(current: Pinned, change: Transition, expectedPin: string): Promise<Pinned> {
  const next = verifyCard(change.next, expectedPin)
  const { epoch, previous, signature } = change
  if (!Number.isSafeInteger(epoch) || epoch < 1 || epoch !== current.epoch + 1 ||
      previous !== fingerprint(current.card) || current.card.account !== next.account ||
      current.card.signing === next.signing || current.card.encryption === next.encryption ||
      !/^[\w-]{86}$/.test(signature)) throw new Error('Discontinuous rotation')
  const key = await crypto.subtle.importKey('raw', publicBytes(current.card.signing), 'Ed25519', false, ['verify'])
  const bytes = Buffer.from(signature, 'base64url')
  if (bytes.toString('base64url') !== signature ||
      !await crypto.subtle.verify('Ed25519', key, bytes, statement({ next, epoch, previous }))) {
    throw new Error('Invalid rotation proof')
  }
  return { card: next, epoch }
}

const prefix = Buffer.from('XR03')
const header = { alg: 'dir', enc: 'A256GCM', typ: 'XAVUO-testnet-recovery-v3' }
const limit = 8
const digest = (frames: Buffer[]) => createHash('sha256').update(assemble(frames)).digest('base64url')

async function key(backup: Backup, salt: Uint8Array) {
  const input = await recoveryMaterial(backup)
  try {
    const raw = await argon2idAsync(input, salt, { m: 65536, p: 4, t: 3, dkLen: 32, version: 19 })
    try {
      return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
    } finally { raw.fill(0) }
  } finally { input.fill(0) }
}

// Bounded one-contact recovery experiment. No XRPL wallet material in this archive.
export class MessagingProfile {
  readonly #account: string
  readonly #contact: Card
  readonly #roots: Buffer[]
  readonly #events: Map<string, number>
  #busy = false

  private constructor(account: string, contact: Card, roots: Buffer[], events: Map<string, number>) {
    this.#account = account
    this.#contact = contact
    this.#roots = roots
    this.#events = events
  }

  static async create(account: string, peer: Peer) {
    const contact = verifyCard(peer.card, peer.pin)
    if (account === contact.account) throw new Error('Invalid route')
    const profile = new MessagingProfile(account, contact, [randomBytes(32)], new Map())
    await profile.current()
    return profile
  }

  get contact() { return this.#contact }
  get epoch() { return this.#roots.length - 1 }
  get count() { return this.#events.size }

  current() {
    if (this.epoch < 0) throw new Error('Locked')
    return epochIdentity(this.#account, this.#roots[this.epoch])
  }

  async rotate(): Promise<Transition> {
    if (this.#busy || this.#roots.length >= limit) throw new Error('Cannot rotate')
    this.#busy = true
    const root = randomBytes(32)
    try {
      const epoch = this.epoch + 1
      const old = await this.current()
      const next = (await epochIdentity(this.#account, root)).card
      const change = { next, epoch, previous: fingerprint(old.card) }
      const signature = await crypto.subtle.sign('Ed25519', old.signer, statement(change))
      if (!this.#roots.length) throw new Error('Locked')
      this.#roots.push(Buffer.from(root))
      return { ...change, signature: Buffer.from(signature).toString('base64url') }
    } finally { root.fill(0); this.#busy = false }
  }

  async #open(identity: Identity, frames: Buffer[]) {
    const { card } = identity
    return openMessage(identity, { card: this.contact, pin: fingerprint(this.contact) },
      { from: this.contact.account, to: card.account }, frames)
  }

  // Only new events encrypted for the active epoch may enter the recovery index.
  async receive(frames: Buffer[]) {
    const copy = frames.map(frame => Buffer.from(frame))
    const id = digest(copy)
    const epoch = this.epoch
    const message = await this.#open(await this.current(), copy)
    if (this.#busy || epoch !== this.epoch || this.#events.has(id) || this.count >= 32) {
      throw new Error('Duplicate or stale event')
    }
    this.#events.set(id, epoch)
    return message
  }

  async history(frames: Buffer[]) {
    const copy = frames.map(frame => Buffer.from(frame))
    const epoch = this.#events.get(digest(copy))
    if (epoch === undefined) throw new Error('Unindexed event')
    return this.#open(await epochIdentity(this.#account, this.#roots[epoch]), copy)
  }

  async archive(backup: Backup) {
    if (this.#busy || this.epoch < 0) throw new Error('Cannot archive')
    this.#busy = true
    const salt = randomBytes(16)
    const clear = Buffer.from(JSON.stringify([this.#account, this.contact,
      this.#roots.map(root => root.toString('base64url')), [...this.#events]]))
    try {
      const token = await new CompactEncrypt(clear).setProtectedHeader(header).encrypt(await key(backup, salt))
      if (this.epoch < 0) throw new Error('Locked')
      return split(Buffer.concat([prefix, salt, Buffer.from(token)]))
    } finally { clear.fill(0); this.#busy = false }
  }

  static async restore(backup: Backup, account: string, frames: Buffer[], minEpoch = 0) {
    const data = assemble(frames)
    if (data.length < 100 || !data.subarray(0, 4).equals(prefix) ||
        !Number.isSafeInteger(minEpoch) || minEpoch < 0) throw new Error('Invalid archive')
    const roots: Buffer[] = []
    try {
      const { plaintext, protectedHeader } = await compactDecrypt(data.subarray(20).toString('utf8'),
        await key(backup, data.subarray(4, 20)), {
          keyManagementAlgorithms: [header.alg], contentEncryptionAlgorithms: [header.enc],
        })
      try {
        const [owner, card, secrets, entries] = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext))
        if (owner !== account || owner === card.account || protectedHeader.typ !== header.typ ||
            !Array.isArray(secrets) || secrets.length <= minEpoch || secrets.length > limit ||
            new Set(secrets).size !== secrets.length || !Array.isArray(entries) || entries.length > 32) throw new Error()
        for (const secret of secrets) roots.push(publicBytes(secret))
        const events = new Map<string, number>()
        for (const [id, epoch] of entries) {
          publicBytes(id)
          if (!Number.isInteger(epoch) || epoch < 0 || epoch >= roots.length || events.has(id)) throw new Error()
          events.set(id, epoch)
        }
        const profile = new MessagingProfile(owner, verifyCard(card, fingerprint(card)), roots, events)
        await profile.current()
        return profile
      } finally { plaintext.fill(0) }
    } catch {
      for (const secret of roots) secret.fill(0)
      throw new Error('Cannot recover messaging profile')
    }
  }

  lock() {
    for (const root of this.#roots) root.fill(0)
    this.#roots.length = 0
    this.#events.clear()
  }
}
