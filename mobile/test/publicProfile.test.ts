import assert from 'node:assert/strict'
import test from 'node:test'
import { visibility, toggleField } from '../src/profileVisibility.ts'
import { strings } from '../src/i18n.ts'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { decodeAccountID } from 'ripple-address-codec'
import { generate, identify, type Profile } from '../src/core.ts'
import { selectRuntime, CancelledSpend, privateMode } from '../src/realms.ts'
import { publishIdentity, hash } from '../src/transport.ts'
import {
  profileSettings,
  parseProfile,
  readPublic,
  publicStatus,
  resolvePin,
  cleared,
} from '../src/publicProfile.ts'
import { avatarTokens, gnocchito, quorumGallery } from '../src/nfts.ts'
import { artwork, ipfsPath } from '../src/ipfs.ts'
const other = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh'
const id = (issuer: string, n = 1) =>
  '00080000' +
  Buffer.from(decodeAccountID(issuer)).toString('hex').toUpperCase() +
  n.toString(16).toUpperCase().padStart(16, '0')
const cid = 'Qm' + 'A'.repeat(44)
const token = {
  NFTokenID: id(gnocchito),
  Issuer: gnocchito,
  NFTokenTaxon: 1,
  URI: Buffer.from('ipfs://' + cid).toString('hex'),
}
test('the official gallery is paged, network scoped and filtered by owner, issuer and collection', async () => {
  let calls = 0
  const request = async (cmd: string, args: any) => {
    calls++
    assert.equal(cmd, 'account_nfts')
    assert.equal(args.ledger_index, 10)
    assert.equal(args.account, gnocchito)
    return {
      validated: true,
      account: gnocchito,
      ledger_index: 10,
      ...(args.marker
        ? {
            account_nfts: [
              token,
              { ...token, Issuer: other, NFTokenID: id(other) },
              { ...token, NFTokenTaxon: 2, NFTokenID: id(gnocchito, 102) },
            ],
          }
        : {
            marker: 'two',
            account_nfts: Array.from({ length: 100 }, (_, i) => ({
              ...token,
              NFTokenID: id(gnocchito, i + 2),
            })),
          }),
    }
  }
  await assert.rejects(avatarTokens(request, 10, other, 'g', 'Testnet'))
  assert.equal(calls, 0)
  const list = await avatarTokens(request, 10, other, 'g', 'Mainnet')
  assert.equal(list.length, 101)
  assert.equal(calls, 2)
  assert.equal(list[0].ipfs, cid)
})
test('ownership, Quorum pins, gallery transfers and unpinning', async () => {
  for (const issuer of [quorumGallery, gnocchito, other]) {
    let held = true
    const request = async (_cmd: string, args: any) => ({
      validated: true,
      account: args.account,
      ledger_index: 10,
      account_nfts:
        held && args.account === issuer ? [{ ...token, Issuer: issuer, NFTokenID: id(issuer) }] : [],
    })
    assert.equal((await resolvePin(request, 10, other, id(issuer), 'Mainnet'))?.id, id(issuer))
    assert.equal(!!(await resolvePin(request, 10, other, id(issuer), 'Testnet')), issuer === other)
    held = false
    assert.equal(await resolvePin(request, 10, other, id(issuer), 'Mainnet'), undefined)
  }
  assert.equal(await resolvePin(async () => assert.fail(), 10, other, cleared, 'Mainnet'), undefined)
})
test('IPFS accepts just a CID path, switches gateways and never executes external URLs', async () => {
  for (const v of [
    'https://example.org/a',
    'data:text/html,x',
    'ipfs://' + cid + '/../x',
    cid + '?a=1',
    cid + '%2f',
    'file:///tmp',
  ])
    assert.equal(ipfsPath(v), undefined)
  const next = 'Qm' + 'B'.repeat(44)
  let times = 0
  const image = 'data:image/jpeg;base64,AAAA'
  assert.equal(
    await artwork(
      cid,
      async (_, path) => {
        if (!times++) throw Error()
        return path === cid ? JSON.stringify({ image: 'ipfs://' + next }) : image
      },
      () => true
    ),
    image
  )
  assert.equal(times, 3)
  assert.equal(
    await artwork(
      cid,
      async (_, p) => {
        assert.equal(p, cid)
        return '{"image":"http://localhost"}'
      },
      () => true
    ),
    undefined
  )
  assert.equal(
    await artwork(
      cid,
      async () => assert.fail(),
      () => false
    ),
    undefined
  )
})
const row = (name: string, bio: string) => ({
  validated: true,
  meta: { TransactionResult: 'tesSUCCESS' },
  ledger_index: 7,
  tx_json: { Account: other, TransactionType: 'AccountSet', ...profileSettings({ fields: { name, bio } }) },
})
test('public fields are independent, clearable and attributed to the account at a validated height', async () => {
  for (const name of ['', 'Lago'])
    for (const bio of ['', 'Árbol']) {
      const r = row(name, bio)
      assert.deepEqual(parseProfile(r, other, 10), { name, bio })
      assert.equal(parseProfile(r, gnocchito, 10), undefined)
      assert.equal(parseProfile(r, other, 6), undefined)
      assert.equal(parseProfile({ ...r, validated: false }, other, 10), undefined)
      assert.equal(parseProfile({ ...r, meta: { TransactionResult: 'tecFAILED' } }, other, 10), undefined)
      assert.equal(
        parseProfile({ ...r, tx_json: { ...r.tx_json, TransactionType: 'Payment' } }, other, 10),
        undefined
      )
    }
  assert.throws(() => row('a\nb', ''))
  assert.throws(() => row('', 'x'.repeat(101)))
  assert.deepEqual(profileSettings({ locator: cleared }), { WalletLocator: cleared })
  const x = await readPublic(
    async (cmd) =>
      cmd === 'account_info'
        ? { validated: true, account_data: { Account: other, Sequence: 2 }, ledger_index: 10 }
        : {
            account: other,
            validated: true,
            ledger_index_max: 10,
            transactions: [row('', ''), row('old', 'old')],
          },
    10,
    other,
    'Testnet'
  )
  assert.deepEqual(x.fields, { name: '', bio: '' })
})
test('offline Testnet publication confirms before signing, checks fees and stores a receipt before submit', async () => {
  const p = await identify(generate(randomBytes(48)))
  const prior = { locator: cleared, sequence: 2 }
  let saved: Profile | undefined,
    fee = '10',
    sent = 0,
    approve = false
  const original = globalThis.WebSocket
  class Mock {
    readyState = 1
    onopen?: () => void
    onmessage?: (e: { data: string }) => void
    constructor() {
      queueMicrotask(() => this.onopen?.())
    }
    close() {}
    send(raw: string) {
      const { command, id, tx_blob } = JSON.parse(raw)
      const data: any = {
        server_info: {
          info: { network_id: 1, complete_ledgers: '1-10', validated_ledger: { seq: 10, age: 0 } },
        },
        fee: { drops: { open_ledger_fee: fee } },
        server_state: { state: { validated_ledger: { seq: 10, reserve_base: 10, reserve_inc: 1 } } },
        account_info: {
          validated: true,
          ledger_index: 10,
          account_data: { Account: p.account, Balance: '1000', Sequence: 2, OwnerCount: 0 },
        },
        submit: {},
      }
      if (command === 'submit') {
        const tx = decode(tx_blob)
        assert.equal(saved?.publicJob?.hash, hash(tx_blob))
        assert.equal(tx.TransactionType, 'AccountSet')
        assert.equal(tx.Account, p.account)
        assert.equal(tx.Fee, '10')
        assert.equal(tx.Amount, undefined)
        assert.equal(tx.WalletLocator, undefined)
        assert.deepEqual(tx.Memos, profileSettings({ fields: { name: 'N', bio: '' } }).Memos)
        sent++
      }
      this.onmessage?.({
        data: JSON.stringify({ id, status: 'success', type: 'response', result: data[command] }),
      })
    }
  }
  globalThis.WebSocket = Mock as any
  try {
    selectRuntime(p, async (s) => s.kind === 'public' && s.fee === '10' && approve)
    const run = () =>
      publishIdentity(
        p,
        prior,
        { fields: { name: 'N', bio: '' } },
        () => true,
        async (q) => {
          saved = q
        }
      )
    await assert.rejects(run(), CancelledSpend)
    assert.equal(saved, undefined)
    approve = true
    fee = '101'
    await assert.rejects(run())
    assert.equal(sent, 0)
    fee = '10'
    const q = await run()
    assert.equal(sent, 1)
    await assert.rejects(
      publishIdentity(
        q,
        prior,
        { locator: cleared },
        () => true,
        async () => {}
      )
    )
    assert.equal(await publicStatus(async () => null, q, 20, 1), 'pending')
    assert.equal(await publicStatus(async () => null, q, 23, 1), 'expired')
    const receipt = {
      validated: true,
      hash: q.publicJob!.hash,
      ledger_index: 11,
      tx_json: { TransactionType: 'AccountSet', Account: q.account, Sequence: 2 },
      meta: { TransactionResult: 'tesSUCCESS' },
    }
    assert.equal(await publicStatus(async () => receipt, q, 20, 1), 'synced')
    await assert.rejects(publicStatus(async () => ({ ...receipt, hash: 'wrong' }), q, 20, 1))
    assert.equal(privateMode, false)
    const main = { ...p, mainnet: true as const }
    selectRuntime(main, async () => true)
    await assert.rejects(
      publishIdentity(
        main,
        prior,
        { locator: cleared },
        () => true,
        async () => {}
      )
    )
    assert.equal(sent, 1)
  } finally {
    globalThis.WebSocket = original
    selectRuntime()
  }
})

test('older public text resumes at a ledger boundary without reusing node markers', async () => {
  let round = 0
  const read = async (cmd: string, input: any) => {
    if (cmd === 'account_info')
      return {
        validated: true,
        account_data: { Account: other, Sequence: 2 },
        ledger_index: input.ledger_index,
      }
    if (round >= 6) {
      assert.equal(input.ledger_index_max, 10)
      assert.equal(input.marker, undefined)
    }
    return {
      account: other,
      validated: true,
      ledger_index_max: input.ledger_index_max,
      marker: ++round,
      transactions: [round <= 6 ? { ledger_index: 16 - round } : row('Sur', 'Lago')],
    }
  }
  const first = await readPublic(read, 16, other, 'Testnet')
  assert.equal(first.partial, true)
  const older = await readPublic(read, 30, other, 'Testnet', first)
  assert.deepEqual(older.fields, { name: 'Sur', bio: 'Lago' })
})

test('profile visibility distinguishes pending edits, history and incomplete reads', () => {
  assert.equal(visibility('', ''), 'fieldOffline')
  assert.equal(visibility('', '', true), 'fieldUnverified')
  assert.equal(visibility('', 'A'), 'fieldWillPublish')
  assert.equal(visibility('A', 'B'), 'fieldWillPublish')
  assert.equal(visibility('A', 'A'), 'fieldPublished')
  assert.equal(visibility('A', ''), 'fieldWillRemove')
  assert.equal(toggleField(false, 'A', 'private'), '')
  assert.equal(toggleField(true, 'A', 'private'), 'A')
  assert.equal(toggleField(true, 'A'), 'A')
  assert.equal(toggleField(true, '', 'chosen'), 'chosen')
  assert.match(strings.publicWarning[1], /sin cifrar/i)
  assert.match(strings.publicWarning[1], /historial/i)
  assert.match(strings.contactPrivacy[1], /extremo a extremo/)
})
