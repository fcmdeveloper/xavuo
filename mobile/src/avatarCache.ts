import { AvatarDisk } from './avatarDisk.ts'
import type { Token } from './nfts.ts'
import type { PublicIdentity } from './publicProfile.ts'

// Display hints only. Ownership, access, public edits and signatures always use fresh XRPL reads.
class Recent<T> {
  private entries = new Map<string, { value: T; time: number }>()

  get(key: string, now = Date.now()) {
    const entry = this.entries.get(key)
    if (!entry) return
    if (now >= entry.time && now - entry.time < 5 * 60_000) return entry.value
    this.entries.delete(key)
  }

  remember(key: string, value?: T, now = Date.now()) {
    this.entries.delete(key)
    if (!value) return
    if (this.entries.size >= 128) this.entries.delete(this.entries.keys().next().value!)
    this.entries.set(key, { value, time: now })
  }
}

function freshSession() {
  const images = new Map<string, string>()
  return {
    disk: new AvatarDisk(images),
    verified: new Recent<Token>(),
    published: new Recent<PublicIdentity>(),
    loading: new Map<string, Promise<Token[]>>(),
    images,
    downloads: new Map<string, Promise<string | undefined>>(),
  }
}

let session = freshSession()
export const avatarSession = () => session

// Use a new object so late callbacks from a previous unlock can never fill the new maps.
export function resetAvatars() {
  session.disk.stop()
  session = freshSession()
}
