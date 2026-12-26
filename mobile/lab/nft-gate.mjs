// A shared exercise for the offline regression and the opt-in Testnet driver.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { generate, identify } from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import { addSpace, directory, grant, postPlan, respond } from '../src/groups.ts'
import { requireCollection, readNFTs, CollectionError } from '../src/nfts.ts'
import { canResubmitGroup, merge, prepare } from '../src/transport.ts'

const entropy = async () => randomBytes(48)
const id = () => randomBytes(16).toString('hex')
const card = (p) => parseCode(publicCode(mine(p)))
const link = (p) => directory(p).memberships[0]

export async function gateTrial(start) {
  const a = await identify(generate(await entropy()), false, 'split')
  const b = await identify(generate(await entropy()), false, 'split')
  assert.notEqual(a.account, b.account)
  const gate = [a.account, 6]
  const s = {
    id: id(),
    owner: a.account,
    kind: 'community',
    name: 'Lake',
    description: '',
    channels: [{ name: 'General', mode: 'talk' }],
    gate,
  }
  const { call, mint, give, context, publish, finish } = await start(a, b, gate[1])
  const first = await mint()
  const second = await mint()
  assert.notEqual(first, second)
  const inventory = async (p, ledger) => (await readNFTs(call, p.account, ledger)).map((x) => x.id).sort()
  const before = (await context(a)).ledger
  assert.deepEqual(await inventory(a, before), [first, second].sort())
  await requireCollection(call, before, gate, [a.account])
  let owner = addSpace(pair(a, card(b)), s),
    member = pair(b, card(a))
  const blocked = async (from, to, event) => {
    const { sequence, ledger, fee } = await context(from)
    // Never sign if a regression accidentally reaches the encryption step.
    await assert.rejects(
      prepare(
        from,
        card(to),
        event,
        async () => {
          throw Error('Gate bypass')
        },
        sequence,
        ledger,
        fee,
        call
      ),
      CollectionError
    )
  }
  const exchange = async (from, to, event) => {
    const { sequence, ledger, fee } = await context(from)
    const pending = await prepare(from, card(to), event, entropy, sequence, ledger, fee, call)
    const row = await publish(pending, event.action)
    const sender = merge({ ...from, pending }, [row], row.ledger_index)
    const receiver = merge(to, [row], row.ledger_index)
    assert.ok(!sender.pending)
    for (const p of [sender, receiver])
      assert.equal(p.letters.find((x) => x.hash === pending.hash)?.event?.action, event.action)
    return [sender, receiver, pending]
  }
  await blocked(owner, member, grant(s, 'member'))
  await give(a, b, second)
  const joined = (await context(b)).ledger
  assert.deepEqual(await inventory(b, joined), [second])
  await requireCollection(call, joined, gate, [a.account, b.account])
  ;[owner, member] = await exchange(owner, member, grant(s, 'member'))
  assert.deepEqual(link(member).space.gate, gate)
  ;[member, owner] = await exchange(member, owner, respond(link(member), 'accept'))
  assert.equal(link(owner).status, 'active')
  const post = (p) => postPlan(p, s, 'General', 'Lake', id())[0].event
  const previous = owner
  const [writer, reader, pending] = await exchange(owner, member, post(owner))
  owner = writer
  member = reader
  assert.equal(directory(member).posts.length, 1)
  // Replay only the authorization predicate on the saved pre-send state.
  const queued = { ...previous, pending }
  assert.ok(await canResubmitGroup(queued, call, joined))
  await give(b, a, second)
  const after = (await context(b)).ledger
  assert.ok(after > joined)
  assert.deepEqual(await inventory(b, after), [])
  assert.deepEqual(await inventory(a, after), [first, second].sort())
  assert.equal(await canResubmitGroup(queued, call, after), false)
  await blocked(owner, member, post(owner))
  await blocked(member, owner, post(member))
  assert.equal(directory(member).posts.length, 1)
  ;[owner, member] = await exchange(owner, member, respond(link(owner), 'remove'))
  assert.equal(link(owner).status, 'closed')
  assert.equal(directory(member).spaces.length, 0)
  await finish()
}
