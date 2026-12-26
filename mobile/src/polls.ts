import type { Letter, Pending, Trouble } from './core.ts'
import type { Ballot } from './groups.ts'
import { sha256 } from '@noble/hashes/sha2.js'
import { hex, utf8 } from '@scure/base'
type Entry = Letter | Pending | Trouble
export type Poll = { id: string; question: string; options: string[]; votes: Map<string, number> }
export function ballotOf(x: Entry) {
  const e = x.event
  if (e?.kind === 'space' && e.action === 'post') return e.ballot
}
// Called on one channel, after authorization and per-author delivery deduplication.
// A vote refers to the same question across recipients, not to a recipient-specific payment.
export function tally(entries: Entry[]) {
  const polls = new Map<string, Poll>(),
    byMessage = new Map<string, Poll>()
  for (const x of entries) {
    const e = x.event
    if (!('ledger' in x) || e?.kind !== 'space' || e.action !== 'post' || e.ballot?.[0] !== 'poll') continue
    const [, ...options] = e.ballot
    const id = hex.encode(
      sha256(utf8.decode(JSON.stringify([e.owner, e.id, e.channel, x.from, e.batch, e.body, options])))
    )
    const poll = { id, options, question: e.body, votes: new Map<string, number>() }
    polls.set(id, poll)
    byMessage.set(x.hash, poll)
  }
  // A recipient can receive a vote before its copy of the question.
  for (const x of entries) {
    const v = ballotOf(x)
    if (!('ledger' in x) || v?.[0] !== 'vote') continue
    const poll = polls.get(v[1])
    if (poll && v[2] < poll.options.length) poll.votes.set(x.from, v[2])
  }
  return byMessage
}
export function summary(v: Ballot | undefined, body: string, polls: Map<string, Poll>) {
  if (!v) return body
  if (v[0] === 'poll') return [body, ...v.slice(1)].join('\n')
  const p = [...polls.values()].find((x) => x.id === v[1])
  if (!p?.options[v[2]]) return '…' + v[1].slice(-8) + ' · ' + (v[2] + 1)
  return p.question + '\n✓ ' + p.options[v[2]]
}
