import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import {
  identify,
  generate,
  type Profile,
  type SocialEvent,
  encodeProfile,
  decodeProfile,
} from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import { prepare, merge } from '../src/transport.ts'
import { markRead, unreadCounts } from '../src/unread.ts'
import { toggleBlock } from '../src/social.ts'
import { usage, readWallet, xrp } from '../src/wallet.ts'

const rng = async () => randomBytes(48)
const create = async () => identify(generate(await rng()))
const card = (p: Profile) => parseCode(publicCode(mine(p)))
const baseline = { low: 1, high: 100, gap: false, origin: true }
async function row(sender: Profile, target: Profile, index: number, text: string | SocialEvent) {
  const peer = card(target)
  const tx = await prepare(
    sender.peers?.some((x) => x.pin === peer.pin) ? sender : pair(sender, peer),
    peer,
    text,
    rng,
    index,
    100,
    '10'
  )
  return {
    hash: tx.hash,
    validated: true,
    tx_json: decode(tx.blob),
    ledger_index: 101,
    meta: { TransactionIndex: index, TransactionResult: 'tesSUCCESS', delivered_amount: '1' },
  }
}
test('count new direct letters once per peer, persist locally, and keep other chats unread', async () => {
  const a = await create(),
    b = await create(),
    c = await create()
  const inbox = { ...pair(pair(a, card(b)), card(c)), coverage: baseline }
  const one = await row(b, a, 1, 'one'),
    two = await row(b, a, 2, 'two'),
    three = await row(c, a, 1, 'three')
  const outgoing = await row(a, b, 1, 'sent')
  const profile = await row(b, a, 3, { kind: 'profile', value: { name: 'Example', bio: '', avatar: 2 } })
  const edit = await row(merge(pair(b, card(a)), [one], 103), a, 4, {
    kind: 'edit',
    previous: one.hash,
    text: 'edited',
  })
  const batch = [one, two, three, outgoing, one, profile, edit]
  const next = merge(inbox, batch, 103)
  assert.equal(next.unread?.length, 3)
  assert.equal(unreadCounts(next).get(b.account), 2)
  assert.equal(unreadCounts(next).get(c.account), 1)
  assert.deepEqual(usage(next), { fees: 10n, sent: 1n, missing: 0 })
  const legacy = { ...next, letters: next.letters.map((x) => ({ ...x, fee: undefined })) }
  assert.equal(usage(legacy).missing, 1)
  const rescanned = merge(legacy, [outgoing], 103)
  assert.deepEqual(usage(rescanned), usage(next))
  assert.equal(usage(legacy).missing, 1)
  const session = { key: randomBytes(32), proof: 'mock-profile' }
  const restored = decodeProfile(
    encodeProfile({ ...next, quickSend: true, alerts: { badge: true } }, session, await rng()),
    session
  )
  assert.equal(restored.quickSend, true)
  assert.equal(restored.alerts?.badge, true)
  const reopened = merge(markRead(restored, b.account), batch, 103)
  assert.deepEqual(reopened.unread, [three.hash])
  assert.deepEqual(toggleBlock(reopened, c.account).unread, [])
  assert.equal(a.quickSend, undefined)
  assert.equal(c.unread, undefined)
})
test('initial history, older pages, malformed rows and blocked contacts do not generate notifications', async () => {
  const a = await create(),
    b = await create()
  const inbox = pair(a, card(b))
  const msg = await row(b, a, 1, 'history')
  assert.equal(merge(inbox, [msg], 200).unread, undefined)
  assert.equal(merge({ ...inbox, coverage: { ...baseline, high: 150 } }, [msg], 200).unread, undefined)
  assert.equal(merge({ ...inbox, coverage: baseline }, [{ ...msg, validated: false }], 200).unread, undefined)
  assert.equal(merge({ ...toggleBlock(inbox, b.account), coverage: baseline }, [msg], 200).unread, undefined)
})
test('wallet estimates use integer drops on the same validated ledger, bound to one account', async () => {
  const account_data = { Balance: '12345678', OwnerCount: 3, Account: 'test' }
  const snapshot = { validated: true, ledger_index: 110, account_data }
  const read = (overrides: object = {}) =>
    readWallet(
      async (command, params) => {
        if (command === 'server_state')
          return { state: { validated_ledger: { seq: 110, reserve_base: 1000000, reserve_inc: 200000 } } }
        assert.equal(command, 'account_info')
        assert.deepEqual(params, { ledger_index: 110, account: 'test' })
        return { ...snapshot, ...overrides }
      },
      'test',
      100
    )
  assert.deepEqual(await read(), { ledger: 110, reserve: 1600000n, balance: 12345678n, available: 10745678n })
  assert.equal(xrp(10745678n), '10.745678 XRP')
  assert.equal(xrp(1n), '0.000001 XRP')
  assert.equal((await read({ account_data: { ...account_data, Balance: '1' } }))?.available, 0n)
  for (const invalid of [
    { validated: false },
    { ledger_index: 111 },
    { account_data: { ...account_data, Account: 'other' } },
    { account_data: { ...account_data, Balance: '1.5' } },
  ])
    await assert.rejects(read(invalid))
})
