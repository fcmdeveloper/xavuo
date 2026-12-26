import { identify, type Words, type Peer, type Profile } from './core.ts'
import { pair } from './envelope.ts'
import { sync, type Active } from './transport.ts'

export class Mismatch extends Error {}
// No local keys, cached messages, signed bytes or previous checkpoints are used.
export async function reconstruct(
  words: Words,
  expected: string,
  contact: Peer,
  active: Active,
  progress: (count: number) => void = () => {},
  read = sync,
  mode: 'legacy' | 'split' = 'legacy'
) {
  const empty = await identify(words, !!contact.card.mainnet, mode).catch(() => {
    throw new Mismatch()
  })
  if (empty.pin !== expected) throw new Mismatch()
  let clean: Profile = pair(empty, contact)
  for (let n = 0; n < 32; n++) {
    if (!active()) throw Error()
    const result = await read(clean, active, false, n ? 'older' : 'latest')
    if (!active()) throw Error()
    const c = result.profile.coverage
    if (!c || (clean.coverage && c.low >= clean.coverage.low && !c.gap)) throw Error()
    clean = result.profile
    progress(clean.letters?.length ?? 0)
    if (c.origin || c.gap) break
  }
  return { letters: clean.letters ?? [], coverage: clean.coverage! }
}
