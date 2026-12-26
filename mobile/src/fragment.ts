import { hex, utf8 } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'
import type { Letter } from './core.ts'
import { maxBytes } from './envelope.ts'

export type Fragment = {
  kind: 'fragment'
  batch: string
  digest: string
  index: number
  total: number
  text: string
}
const capacity = 600
// A code point can leave at most three bytes unused in a part.
export const maxLong = 8 * (capacity - 3)
const hash = (text: string) => hex.encode(sha256(utf8.decode(text)))
export function chunks(text: string) {
  const data = utf8.decode(text)
  if (data.length > maxLong || utf8.encode(data) !== text) throw Error('Invalid text')
  if (data.length <= maxBytes) return [text]
  const result: string[] = []
  for (let start = 0; start < data.length; ) {
    let end = Math.min(start + capacity, data.length)
    while (end < data.length && (data[end] & 192) === 128) end--
    result.push(utf8.encode(data.subarray(start, end)))
    start = end
  }
  return result
}
export function fragments(text: string, batch: string): Fragment[] {
  const pieces = chunks(text)
  if (!text.trim() || pieces.length < 2 || !/^[a-f0-9]{32}$/.test(batch))
    throw Error('Invalid multipart message')
  const digest = hash(text)
  return pieces.map((text, index) => ({ kind: 'fragment', text, batch, digest, index, total: pieces.length }))
}

// The fixed-width header is inside the signed, encrypted XV04 envelope.
export function encodeFragment(f: Fragment) {
  if (
    !/^[a-f0-9]{32}$/.test(f.batch) ||
    !/^[a-f0-9]{64}$/.test(f.digest) ||
    !Number.isInteger(f.total) ||
    f.total < 2 ||
    f.total > 8 ||
    !Number.isInteger(f.index) ||
    f.index < 0 ||
    f.index >= f.total ||
    typeof f.text !== 'string' ||
    !f.text ||
    utf8.decode(f.text).length > capacity ||
    utf8.encode(utf8.decode(f.text)) !== f.text
  )
    throw Error('Invalid part')
  return '~F1' + f.batch + f.digest + f.index + f.total + f.text
}
export function parseFragment(raw: string): Fragment {
  const part: Fragment = {
    kind: 'fragment',
    batch: raw.slice(3, 35),
    digest: raw.slice(35, 99),
    index: Number(raw[99]),
    total: Number(raw[100]),
    text: raw.slice(101),
  }
  if (encodeFragment(part) !== raw) throw Error('Noncanonical part')
  return part
}
export function matches(a: Fragment, b: Fragment) {
  return (
    a.batch === b.batch &&
    a.total === b.total &&
    a.index === b.index &&
    a.digest === b.digest &&
    a.text === b.text
  )
}
// Keep every validated transaction in storage. Present one entry per route and batch.
// The last numbered part is the single receipt reference, independent of scan order.
export function collapseFragments(letters: Letter[]): Letter[] {
  if (!letters.some((l) => l.event?.kind === 'fragment')) return letters
  const groups = new Map<
    string,
    { first: Fragment; rows: Map<number, Letter & { event: Fragment }>; conflict: boolean }
  >()
  const result: Letter[] = []
  for (const l of letters) {
    const part = l.event
    if (part?.kind !== 'fragment') {
      result.push(l)
      continue
    }
    const key = JSON.stringify([l.from, l.to, part.batch])
    let group = groups.get(key)
    if (!group) {
      group = { first: part, rows: new Map(), conflict: false }
      groups.set(key, group)
    }
    const old = group.rows.get(part.index)
    if (
      part.total !== group.first.total ||
      part.digest !== group.first.digest ||
      (old && !matches(old.event, part))
    )
      group.conflict = true
    else if (!old || l.sequence < old.sequence) group.rows.set(part.index, { ...l, event: part })
  }
  for (const { first, rows, conflict } of groups.values()) {
    if (conflict) continue
    const ordered = [...rows.values()].sort((a, b) => a.event.index - b.event.index)
    const anchor = ordered[ordered.length - 1]
    const parts = { batch: first.batch, hashes: ordered.map((l) => l.hash), total: first.total }
    if (ordered.length !== first.total) {
      result.push({ ...anchor, text: '', parts })
      continue
    }
    const text = ordered.map((l) => l.event.text).join('')
    try {
      const canonical = fragments(text, first.batch)
      if (
        canonical.length === ordered.length &&
        canonical.every((part, i) => matches(part, ordered[i].event))
      )
        result.push({ ...anchor, text, event: undefined, parts })
    } catch {
      /* Discard malformed combinations without interrupting other conversations. */
    }
  }
  return result
}
