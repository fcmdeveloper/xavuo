// Separate live opt-in. No profile imports, no automatic submission retries.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'
import { decode } from 'ripple-binary-codec'
import { generate, identify } from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import { privateMode, selected } from '../src/realms.ts'
import { directText, editOutbox, head, reconcileQueue } from '../src/outbox.ts'
import { timeline } from '../src/social.ts'
import { fund, funded, sendQueued, sync } from '../src/transport.ts'
if (process.argv.length !== 3 || process.argv[2] !== '--testnet-2-accounts-3-parts')
  throw Error('Opt-in required')
const active = () => !privateMode && selected() === 'Testnet'
const entropy = async () => randomBytes(48)
const card = (p) => parseCode(publicCode(mine(p)))
const fees = new Map()
let stage = 'initial'
async function waitFor(read) {
  for (let i = 0; i < 18; i++) {
    const result = await read().catch(() => null)
    if (result) return result
    await pause(2200)
  }
  throw Error('Not validated')
}
async function trial() {
  assert.ok(active())
  const a = await identify(generate(await entropy()), false, 'split')
  const b = await identify(generate(await entropy()), false, 'split')
  assert.notEqual(a.account, b.account)
  const peer = card(b)
  const sender = pair(a, peer)
  const receiver = pair(b, card(a))
  const text = 'Lago 🌊 '.repeat(150)
  let p = editOutbox(sender, { add: directText(sender, peer, text, randomBytes(16).toString('hex')) })
  for (const who of [a, b]) {
    stage = 'fund'
    await fund(who.account, active)
    await waitFor(() => funded(who.account, active))
  }
  for (let i = 0; i < 3; i++) {
    stage = 'send ' + (i + 1)
    const item = head(p, b.account)
    assert.ok(active() && item && fees.size === i)
    await sendQueued(p, item, entropy, active, async (next) => {
      const q = next.pending
      const tx = decode(q.blob)
      assert.ok(
        active() &&
          fees.size === i &&
          !fees.has(q.hash) &&
          q.event.kind === 'fragment' &&
          q.event.total === 3 &&
          q.event.index === i
      )
      assert.ok(
        tx.TransactionType === 'Payment' &&
          tx.Account === a.account &&
          tx.Destination === b.account &&
          tx.Amount === '1' &&
          tx.Memos.length === 1
      )
      assert.match(tx.Fee, /^(?:[1-9][0-9]?|100)$/)
      assert.equal(tx.Memos[0].Memo.MemoData.slice(102, 110), '58563034')
      p = reconcileQueue(p, next, item.id)
      fees.set(q.hash, Number(tx.Fee))
    })
    stage = 'validate ' + (i + 1)
    const hash = p.pending.hash
    p = await waitFor(async () => {
      const { profile } = await sync(p, active, false, 'rebuild')
      return !profile.pending && profile.letters?.some((l) => l.hash === hash)
        ? reconcileQueue(p, profile)
        : null
    })
    console.log(
      'Validated part',
      i + 1,
      'ledger',
      p.letters.find((l) => l.hash === hash).ledger,
      'fee',
      fees.get(hash)
    )
  }
  stage = 'rebuild'
  assert.equal(p.outbox, undefined)
  const restored = await waitFor(async () => {
    const { profile } = await sync(receiver, active, false, 'rebuild')
    return profile.letters?.length === 3 ? profile : null
  })
  for (const profile of [p, restored, (await sync(restored, active, false, 'rebuild')).profile]) {
    const entries = timeline(profile.letters)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].text, text)
    assert.deepEqual(entries[0].parts.hashes, [...fees.keys()])
  }
  console.log(
    'Testnet verified',
    Buffer.byteLength(text),
    'bytes, 1 message, total drops',
    3 + [...fees.values()].reduce((x, y) => x + y, 0)
  )
}
trial().catch(() => {
  console.error('Stopped at', stage, 'signed', fees.size)
  process.exitCode = 1
})
