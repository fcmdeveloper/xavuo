import { base64, hex, utf8 } from '@scure/base'
import { gcm } from '@noble/ciphers/aes.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import type { Token } from './nfts.ts'

// Independent from profile writes and from all transaction and membership decisions.
export type PreviewStorage = {
  load: (slot: string) => Promise<string | null>
  save: (slot: string, blob: string) => Promise<unknown>
  entropy: () => Promise<Uint8Array>
}
type Entry = { token: Token; time: number }
const day = 86_400_000
const prefix = 'XAVUO/avatar-cache/v1/'
const limit = 384 * 1024

function derive(key: Uint8Array, purpose: string, wallet: string) {
  return hkdf(sha256, key, undefined, utf8.decode(prefix + purpose + '/' + wallet), 32)
}

export function previewSlot(key: Uint8Array, wallet: string) {
  return hex.encode(derive(key, 'slot', wallet))
}

export class AvatarDisk {
  private items = new Map<string, Entry>()
  private touched = new Set<string>()
  private listeners = new Set<() => void>()
  private revision = 0
  private timer?: ReturnType<typeof setTimeout>
  private key?: Uint8Array
  private slot = ''
  private storage?: PreviewStorage
  private loading = false
  private dirty = false
  private saving = false
  private images: Map<string, string>

  constructor(images: Map<string, string>) {
    this.images = images
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  snapshot = () => this.revision
  private notify() {
    this.revision++
    for (const listener of this.listeners) listener()
  }
  get(id: string, now = Date.now()) {
    const entry = this.items.get(id)
    if (entry && now >= entry.time && now - entry.time < day) return entry.token
  }

  async start(key: Uint8Array, wallet: string, storage: PreviewStorage) {
    if (this.key) return
    this.key = derive(key, 'encryption', wallet)
    this.slot = previewSlot(key, wallet)
    this.storage = storage
    this.loading = true
    try {
      const blob = await storage.load(this.slot)
      if (!blob || !this.key || blob.length > 600000) return
      const [iv, body] = blob.split('.')
      const clear = gcm(this.key, base64.decode(iv), utf8.decode(prefix + this.slot)).decrypt(
        base64.decode(body)
      )
      try {
        const rows = JSON.parse(utf8.encode(clear))
        if (!Array.isArray(rows) || rows.length > 48) return
        const now = Date.now()
        for (const [id, time, token, image] of rows) {
          if (
            typeof id !== 'string' ||
            id.length > 200 ||
            this.touched.has(id) ||
            !Number.isSafeInteger(time) ||
            time > now ||
            now - time >= day ||
            !/^[A-F0-9]{64}$/.test(token?.id) ||
            typeof image !== 'string' ||
            !/^data:image\/(jpeg|png);base64,/.test(image)
          )
            continue
          if (token.ipfs && !this.images.has(token.ipfs)) this.images.set(token.ipfs, image)
          this.items.set(id, { time, token: token.ipfs ? token : { ...token, image } })
        }
        if (this.items.size) this.notify()
      } finally {
        clear.fill(0)
      }
    } catch {
      // A missing, damaged or obsolete cache must never prevent unlocking.
    } finally {
      this.loading = false
      this.touched.clear()
      if (this.dirty) this.schedule()
    }
  }

  record(id: string, token?: Token, now = Date.now()) {
    if (!this.key) return
    if (this.loading) this.touched.add(id)
    const old = this.items.get(id)
    this.items.delete(id)
    if (token && (token.image || token.ipfs)) {
      if (this.items.size >= 128) this.items.delete(this.items.keys().next().value!)
      this.items.set(id, { token, time: now })
    } else if (!old && !this.loading) return
    if (old?.token.id !== token?.id || old?.token.ipfs !== token?.ipfs) this.notify()
    this.schedule()
  }

  downloaded(path: string) {
    for (const entry of this.items.values()) {
      if (entry.token.ipfs === path) return this.schedule()
    }
  }

  private schedule() {
    this.dirty = true
    if (this.timer || this.loading || this.saving || !this.key) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.flush()
    }, 300)
  }

  async flush() {
    if (!this.dirty || !this.key || !this.storage || this.loading || this.saving) return
    this.dirty = false
    this.saving = true
    try {
      const rows: string[] = []
      let bytes = 2
      for (const [id, { token, time }] of [...this.items].reverse()) {
        const image = token.image ?? (token.ipfs && this.images.get(token.ipfs))
        if (!image || !this.get(id)) continue
        const row = JSON.stringify([
          id,
          time,
          { id: token.id, issuer: token.issuer, ipfs: token.ipfs },
          image,
        ])
        if (bytes + row.length + 1 > limit) continue
        bytes += row.length + 1
        rows.push(row)
        if (rows.length === 48) break
      }
      if (!rows.length) {
        await this.storage.save(this.slot, '')
        return
      }
      const nonce = (await this.storage.entropy()).slice(0, 12)
      if (!this.key || nonce.length !== 12) return
      const plain = utf8.decode('[' + rows.join(',') + ']')
      try {
        const cipher = gcm(this.key, nonce, utf8.decode(prefix + this.slot)).encrypt(plain)
        await this.storage.save(this.slot, base64.encode(nonce) + '.' + base64.encode(cipher))
      } finally {
        plain.fill(0)
      }
    } catch {
      // Caching is optional. The next successful refresh can try again.
    } finally {
      this.saving = false
      if (this.dirty) this.schedule()
    }
  }

  stop() {
    clearTimeout(this.timer)
    this.key?.fill(0)
    this.key = undefined
    this.listeners.clear()
    this.items.clear()
    this.images.clear()
  }
}
