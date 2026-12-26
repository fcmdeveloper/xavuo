import { collapseFragments } from './fragment.ts'
import { remembered } from './epochs.ts'
import type { Profile } from './core.ts'

export function unreadCounts(p: Profile) {
  const unseen = new Set(p.unread)
  const counts = new Map<string, number>()
  for (const letter of collapseFragments(p.letters ?? [])) {
    if (
      !unseen.delete(letter.hash) ||
      letter.to !== p.account ||
      (letter.event && letter.event.kind !== 'invoice' && letter.event.kind !== 'payment') ||
      p.blocked?.includes(letter.from)
    )
      continue
    counts.set(letter.from, (counts.get(letter.from) ?? 0) + 1)
  }
  return counts
}

export function channelKey(s: { owner: string; id: string }, channel: string) {
  return ['group', s.owner, s.id, channel].join('.')
}
export function groupCounts(p: Profile, s: { owner: string; id: string }) {
  const unseen = new Set(p.groupUnread)
  const counts = new Map<string, number>()
  for (const letter of p.letters ?? []) {
    const e = letter.event
    if (
      e?.kind === 'space' &&
      e.action === 'post' &&
      e.owner === s.owner &&
      e.id === s.id &&
      unseen.has(letter.hash)
    ) {
      counts.set(e.channel, (counts.get(e.channel) ?? 0) + 1)
    }
  }
  return counts
}

export function markRead(p: Profile, address: string): Profile {
  if (address.startsWith('group.')) {
    if (!p.groupUnread?.length) return p
    const seen = new Set(
      p.letters
        ?.filter(
          ({ event: e, from }) =>
            e?.kind === 'space' &&
            e.action === 'post' &&
            channelKey(e, e.channel) === address &&
            (!e.mls || !!remembered(p, e, e, from))
        )
        .map((l) => l.hash)
    )
    const groupUnread = p.groupUnread.filter((h) => !seen.has(h))
    return groupUnread.length === p.groupUnread.length ? p : { ...p, groupUnread }
  }
  if (!p.unread?.length) return p
  const seen = new Set(p.letters?.filter((l) => l.from === address).map((l) => l.hash))
  const unread = p.unread.filter((hash) => !seen.has(hash))
  return unread.length === p.unread.length ? p : { ...p, unread }
}

// Detect before marking the visible thread read, without playing history or retries.
export function arrival(before: Profile | undefined, after: Profile) {
  if (!before || before.account !== after.account || !after.alerts?.sound) return 0
  const incoming = [...(after.unread ?? []), ...(after.groupUnread ?? [])]
  if (!incoming.length) return 0
  const seen = new Set(
    collapseFragments(before.letters ?? [])
      .filter((l) => l.event?.kind !== 'fragment')
      .map((l) => l.hash)
  )
  return incoming.some((hash) => !seen.has(hash)) ? (after.alerts.tone ?? 1) : 0
}
