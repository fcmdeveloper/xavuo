import { avatarSession } from './avatarCache.ts'

// Only CIDs and simple path segments are passed to the native gateway clients.
export function ipfsPath(uri: unknown) {
  if (typeof uri !== 'string' || uri.length > 512) return
  const path = uri.replace(/^ipfs:\/\/(?:ipfs\/)?/i, '').replace(/^https:\/\/[a-z0-9.-]+\/ipfs\//i, '')
  if (
    /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{50,110})(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127})*$/.test(path)
  )
    return path
}
type Download = (gateway: number, path: string) => Promise<string | null>
let preferred = 0
export async function artwork(path: string, download: Download, active: () => boolean) {
  if (ipfsPath(path) !== path) return
  for (let depth = 0; depth < 2; depth++) {
    const start = preferred
    let next: string | undefined
    for (let i = 0; i < 3 && active(); i++) {
      const gateway = (start + i) % 3
      try {
        const data = await download(gateway, path)
        if (!active() || !data) continue
        if (data.startsWith('data:image/jpeg;base64,')) {
          preferred = gateway
          return data
        }
        if (depth || data.length > 65536) continue
        const meta = JSON.parse(data)
        next = ipfsPath(meta?.image ?? meta?.image_url)
        if (next) {
          preferred = gateway
          break
        }
      } catch {}
    }
    if (!next || next === path) return
    path = next
  }
}
export function cachedThumbnail(path?: string) {
  return path ? avatarSession().images.get(path) : undefined
}
let inflight = 0
const waiting: Array<() => void> = []
export function thumbnailFor(path: string, download: Download, active: () => boolean) {
  const session = avatarSession()
  const { images: cache, downloads: pending } = session
  const live = () => session === avatarSession() && active()
  if (!live()) return Promise.resolve(undefined)
  const cached = cache.get(path)
  if (cached) return Promise.resolve(cached)
  const job = pending.get(path)
  if (job) return job
  const next = (async () => {
    if (inflight >= 3) await new Promise<void>((done) => waiting.push(done))
    else inflight++
    try {
      const data = await artwork(path, download, live)
      if (data && live()) {
        if (cache.size >= 128) cache.delete(cache.keys().next().value!)
        cache.set(path, data)
        session.disk.downloaded(path)
        return data
      }
    } finally {
      const wake = waiting.shift()
      if (wake) wake()
      else inflight--
    }
  })().finally(() => pending.delete(path))
  pending.set(path, next)
  return next
}
