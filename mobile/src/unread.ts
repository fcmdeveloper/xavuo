import type { Profile } from './core.ts'

export function unreadCounts(p: Profile) {
  const unseen = new Set(p.unread)
  const counts = new Map<string, number>()
  for (const letter of p.letters ?? []) {
    if (
      !unseen.delete(letter.hash) ||
      letter.to !== p.account ||
      letter.event ||
      p.blocked?.includes(letter.from)
    )
      continue
    counts.set(letter.from, (counts.get(letter.from) ?? 0) + 1)
  }
  return counts
}

export function markRead(p: Profile, address: string): Profile {
  if (!p.unread?.length) return p
  const seen = new Set(p.letters?.filter((l) => l.from === address).map((l) => l.hash))
  const unread = p.unread.filter((hash) => !seen.has(hash))
  return unread.length === p.unread.length ? p : { ...p, unread }
}
