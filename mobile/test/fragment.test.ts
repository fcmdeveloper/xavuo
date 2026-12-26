import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { utf8 } from '@scure/base'
import { decode } from 'ripple-binary-codec'
import { generate, identify, encodeProfile, decodeProfile, type Profile } from '../src/core.ts'
import { mine, pair, parseCode, publicCode, maxBytes } from '../src/envelope.ts'
import { fragments, chunks, parseFragment, encodeFragment, maxLong } from '../src/fragment.ts'
import { directText, head, editOutbox, nextText, reconcileQueue } from '../src/outbox.ts'
import { timeline, readIndex, canAcknowledge, hideMessage } from '../src/social.ts'
import { trackReceipts, automaticPeer } from '../src/receipts.ts'
import { unreadCounts } from '../src/unread.ts'
import { prepare, merge } from '../src/transport.ts'
const rng = async () => randomBytes(48)
const batch = 'a'.repeat(32)
const message = 'a'.repeat(599) + '🎉' + 'é'.repeat(342) + '  '
test('legacy threshold and canonical multipart framing preserve every Unicode byte', () => {
  assert.equal(chunks('x'.repeat(maxBytes)).length, 1)
  assert.equal(chunks('x'.repeat(maxBytes + 1)).length, 2)
  assert.equal(chunks('x'.repeat(maxLong)).length, 8)
  assert.throws(() => chunks('x'.repeat(maxLong + 1)))
  assert.throws(() => chunks('\uD810'))
  const parts = fragments(message, batch)
  assert.equal(parts.length, 3)
  assert.equal(parts.map((x) => x.text).join(''), message)
  for (const f of parts) {
    const raw = encodeFragment(f)
    assert.ok(utf8.decode(raw).length <= maxBytes)
    assert.deepEqual(parseFragment(raw), f)
  }
  assert.throws(() => encodeFragment({ ...parts[0], total: 9 }))
  assert.throws(() => encodeFragment({ ...parts[0], index: 3 }))
})
test('resume, rebuild, order, conflict, one unread, one read reference and no duplicate spending', async () => {
  const a = await identify(generate(await rng())),
    b = await identify(generate(await rng()))
  const peer = parseCode(publicCode(mine(b))),
    reversed = parseCode(publicCode(mine(a)))
  const original = pair(a, peer)
  const first = directText(original, peer, message, batch)
  let writer = editOutbox(original, { add: first })
  const session = { key: randomBytes(32), proof: 'fixture' }
  const rows: any[] = []
  for (let i = 0; i < 3; i++) {
    const item = head(writer, b.account)!
    const part = nextText(writer, item)!
    assert.ok(typeof part !== 'string' && part.index === i)
    const q = await prepare(writer, peer, part, rng, i + 1, 100, '10')
    const row = {
      validated: true,
      meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' },
      hash: q.hash,
      ledger_index: 101 + i,
      tx_json: decode(q.blob),
    }
    rows.push(row)
    writer = reconcileQueue(writer, { ...writer, pending: q }, item.id)
    writer = decodeProfile(encodeProfile(writer, session, await rng()), session)
    assert.equal(head(writer, b.account), undefined)
    assert.equal(writer.outbox?.length, 1)
    writer = reconcileQueue(writer, merge(writer, [row, row], 110))
    assert.equal(writer.pending, undefined)
  }
  assert.equal(writer.outbox, undefined)
  assert.equal(nextText(writer, first), undefined)
  assert.equal(timeline(writer.letters!)[0].text, message)
  const receiver: Profile = {
    ...pair(b, reversed),
    autoReadAfter: 100,
    coverage: { low: 1, high: 100, origin: true, gap: false },
  }
  const incomplete = merge(receiver, [rows[2], rows[0]], 110)
  const partial = timeline(incomplete.letters!)
  assert.equal(partial.length, 1)
  assert.equal(partial[0].text, '')
  assert.equal(canAcknowledge(incomplete, rows[2].hash, a.account), false)
  assert.equal(unreadCounts(incomplete).size, 0)
  const full = trackReceipts(incomplete, merge(incomplete, [rows[1], ...rows], 110))
  assert.equal(unreadCounts(full).get(a.account), 1)
  assert.deepEqual(full.readCandidates, [rows[2].hash])
  assert.equal(automaticPeer(full, rows[2].hash)?.pin, reversed.pin)
  const entries = timeline(full.letters!)
  assert.equal(entries.length, 1)
  assert.equal(entries[0].text, message)
  assert.deepEqual(
    entries[0].parts?.hashes,
    rows.map((x) => x.hash)
  )
  assert.equal(timeline([...full.letters!].reverse())[0].text, message)
  assert.equal(automaticPeer(hideMessage(full, entries[0], true), rows[2].hash), undefined)
  const seen = await prepare(full, reversed, { kind: 'read', message: rows[2].hash }, rng, 1, 110, '10')
  const readRow = { ...rows[0], ledger_index: 111, hash: seen.hash, tx_json: decode(seen.blob) }
  const read = merge(writer, [readRow], 112)
  assert.equal(readIndex(read).size, 1)
  assert.ok(readIndex(read).has(entries[0].hash))
  const forged = { ...full.letters![0], event: { ...fragments(message, batch)[0], text: 'different' } }
  assert.equal(timeline([...full.letters!, forged]).length, 0)
  assert.equal(timeline([forged, ...full.letters!.slice(1)]).length, 0)
})
