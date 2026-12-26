import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import { identify, generate, encodeProfile, decodeProfile, type Profile } from '../src/core.ts'
import { mine, pair, parseCode, publicCode } from '../src/envelope.ts'
import { prepare } from '../src/transport.ts'
import {
  append,
  blankNote,
  createVault,
  equalNote,
  exportText,
  filterNotes,
  folders,
  importText,
  integrate,
  migrate,
  openVault,
  pack,
  packedSize,
  putVault,
  randomId,
  readVersions,
  ref,
  unpack,
} from '../src/vault.ts'
import { acceptNote, prepareNote } from '../src/vaultLedger.ts'

const rng = async () => randomBytes(48)
const identity = async () => identify(generate(await rng()))
const note = {
  ...blankNote,
  title: 'Fase cinco',
  body: 'Synthetic one',
  folder: 'Test/Agenda',
  tags: 'viaje, plan',
  star: true,
}
async function setup(secret = '') {
  const words = generate(await rng())
  const p = await identify(words)
  const empty = await createVault(p, 'Privada', secret, rng)
  const key = await openVault(p, empty, secret)
  const id = await randomId(rng)
  const v = await append(p, empty, key, id, note, [], rng)
  return { p: putVault(p, v), v, key, id, words }
}
function row(job: Awaited<ReturnType<typeof prepareNote>>, ledger = 102) {
  return {
    validated: true,
    hash: job.hash,
    ledger_index: ledger,
    meta: { TransactionResult: 'tesSUCCESS' },
    tx_json: decode(job.blob),
  }
}
test('a protected vault needs its own secret after local restart and encrypted export', async () => {
  const secret = randomBytes(18).toString('hex')
  const { p, v, words } = await setup(secret)
  const session = { key: randomBytes(32), proof: 'local' }
  const stored = encodeProfile(p, session, await rng())
  const saved = decodeProfile(stored, session).vaults![0]
  for (const marker of [secret, note.title, note.body, note.folder, note.tags])
    assert.ok(!JSON.stringify(saved).includes(marker))
  await assert.rejects(openVault(p, saved, 'incorrect secret'))
  await assert.rejects(openVault(p, saved, ''))
  const archive = exportText(await pack(p, v, v.records, rng))
  const clean = await identify(words)
  const restored = importText(clean, archive).vaults![0]
  assert.ok(
    equalNote(readVersions(clean, restored, await openVault(clean, restored, secret))[0].heads[0], note)
  )
  assert.equal(importText(p, archive).vaults![0].records.length, 1)
  const stranger = await identity()
  assert.throws(() => importText(stranger, archive))
  const tamper = await pack(p, v, v.records, rng)
  tamper[40] ^= 1
  assert.throws(() => unpack(p, tamper))
})
test('legacy migration is atomic, search is local, duplicate autosave does not add a version', async () => {
  const p = { ...(await identity()), notes: [{ title: 'Old', body: 'Body' }] }
  const empty = await createVault(p, 'Local', '', rng)
  const key = await openVault(p, empty, '')
  const migrated = await migrate(p, empty, key, rng)
  assert.equal(p.notes.length, 1)
  assert.equal(migrated.notes.length, 0)
  const v = migrated.vaults![0]
  const old = readVersions(p, v, key)[0].heads[0]
  assert.equal(old.body, 'Body')
  const changed = await append(p, v, key, old.note, note, [old.id], rng)
  const latest = readVersions(p, changed, key)
  assert.deepEqual(folders(latest), ['Test', 'Test / Agenda'])
  assert.equal(filterNotes(latest, '', 'all', 'Test').length, 1)
  assert.equal(filterNotes(latest, '', 'all', 'Tes').length, 0)
  assert.equal(filterNotes(latest, 'viaje', 'star', 'Test / Agenda').length, 1)
  for (const term of ['VIAJE', 'agenda', 'CINCO', 'one'])
    assert.equal(filterNotes(latest, term, 'star').length, 1)
  assert.equal(await append(p, changed, key, old.note, note, [latest[0].heads[0].id], rng), changed)
  const removed = await append(
    p,
    changed,
    key,
    old.note,
    { ...note, deleted: true },
    [latest[0].heads[0].id],
    rng
  )
  const trash = readVersions(p, removed, key)
  assert.equal(filterNotes(trash, '', 'deleted').length, 1)
  assert.equal(filterNotes(trash, '', 'all').length, 0)
  const restored = await append(p, removed, key, old.note, old, [trash[0].heads[0].id], rng)
  assert.equal(readVersions(p, restored, key)[0].versions.length, 4)
})
test('concurrent versions remain separate until an explicit merge, stale writes fail', async () => {
  const { p, v, id, key } = await setup()
  const bases = [ref(v.records[0])]
  const left = await append(p, v, key, id, { ...note, body: 'L' }, bases, rng)
  const right = await append(p, v, key, id, { ...note, body: 'R' }, bases, rng)
  const joined = integrate(putVault(p, left), right).vaults![0]
  const both = readVersions(p, joined, key)[0]
  assert.equal(both.heads.length, 2)
  await assert.rejects(append(p, joined, key, id, note, bases, rng))
  const merged = await append(
    p,
    joined,
    key,
    id,
    { ...note, body: 'LR' },
    both.heads.map((x) => x.id),
    rng
  )
  assert.equal(readVersions(p, merged, key)[0].heads.length, 1)
  assert.equal(readVersions(p, merged, key)[0].versions.length, 4)
})
test('only owner-signed validated no-option AccountSet records restore and drafts stay local', async () => {
  const { p, v, id, key, words } = await setup()
  const first = await prepareNote(p, v.id, ref(v.records[0]), rng, 1, 100, '10')
  const tx = decode(first.blob)
  assert.deepEqual(Object.keys(tx).sort(), [
    'Account',
    'Fee',
    'LastLedgerSequence',
    'Memos',
    'Sequence',
    'SigningPubKey',
    'TransactionType',
    'TxnSignature',
  ])
  assert.equal(tx.TransactionType, 'AccountSet')
  for (const marker of [note.title, note.body, note.folder, note.tags, v.name])
    assert.ok(!first.blob.includes(Buffer.from(marker).toString('hex').toUpperCase()))
  const validated = acceptNote(p, row(first), 110)!
  assert.ok(validated)
  const backed = integrate(p, validated).vaults![0]
  const draft = await append(p, backed, key, id, { ...note, body: 'offline' }, [ref(v.records[0])], rng)
  const final = await append(p, draft, key, id, { ...note, body: 'Published' }, [ref(draft.records[1])], rng)
  const second = await prepareNote(putVault(p, final), v.id, ref(final.records[2]), rng, 2, 103, '100')
  const clean = await identify(words)
  const newer = acceptNote(clean, row(second, 104), 110)!
  const replay = integrate(integrate(integrate(clean, newer), validated), newer).vaults![0]
  const history = readVersions(clean, replay, await openVault(clean, replay, ''))
  assert.equal(history[0].heads.length, 1)
  assert.equal(history[0].heads[0].body, 'Published')
  assert.equal(history[0].versions.length, 2)
  const stranger = await identity()
  assert.equal(acceptNote(stranger, row(first), 110), undefined)
  for (const change of [
    { validated: false },
    { hash: 'F'.repeat(64) },
    { ledger_index: 114 },
    { meta: { TransactionResult: 'tecFAILED' } },
    { tx_json: { ...tx, SetFlag: 1 } },
  ]) {
    assert.equal(acceptNote(clean, { ...row(first), ...change }, 110), undefined)
  }
  await assert.rejects(prepareNote(p, v.id, ref(v.records[0]), rng, 1, 100, '101'))
  const queued = { ...p, vaultJob: first }
  const peer = parseCode(publicCode(mine(stranger)))
  await assert.rejects(prepare(pair(queued, peer), peer, 'blocked', rng, 2, 100, '10'))
  await assert.rejects(prepareNote(queued, v.id, ref(v.records[0]), rng, 2, 100, '10'))
  const large = await append(p, v, key, id, { ...note, body: '🌙'.repeat(800) }, [ref(v.records[0])], rng)
  assert.ok(packedSize(large, [large.records[1]]) > 1019)
  await assert.rejects(prepareNote(putVault(p, large), v.id, ref(large.records[1]), rng, 1, 100, '10'))
})

test('autosave coalesces edits, drains new writes during lock and allows a failed save to be retried', async () => {
  const { draftWriter } = await import('../src/draft.ts')
  let release!: () => void
  const gate = new Promise<void>((done) => {
    release = done
  })
  const saved: string[] = [],
    states: string[] = []
  let fail = true
  const writer = draftWriter<string>(
    async (value) => {
      if (value === 'ab') await gate
      if (value === 'last' && fail) throw Error('disk full')
      saved.push(value)
    },
    (s) => states.push(s),
    5000
  )
  writer.write('a')
  writer.write('ab')
  const closing = writer.flush()
  writer.write('abc')
  release()
  await closing
  assert.deepEqual(saved, ['ab', 'abc'])
  assert.equal(states.at(-1), 'stored')
  writer.write('last')
  await assert.rejects(writer.flush())
  assert.equal(states.at(-1), 'writeError')
  fail = false
  await writer.flush()
  assert.deepEqual(saved, ['ab', 'abc', 'last'])
  writer.dispose()
})

test('outbox is persisted before submission, retries identical bytes and recovery uses its own history cursor', async (t) => {
  const { publishNote, reconcileNote, recoverNotes } = await import('../src/vaultLedger.ts')
  const { p, v, words } = await setup()
  const real = globalThis.WebSocket
  t.after(() => {
    globalThis.WebSocket = real
  })
  const session = { key: randomBytes(32), proof: 'test' }
  let encrypted = '',
    confirmed = false
  const blobs: string[] = []
  let info = 100
  globalThis.WebSocket = class {
    readyState = 1
    onopen!: () => void
    onmessage!: (m: any) => void
    onerror!: () => void
    constructor() {
      queueMicrotask(() => this.onopen())
    }
    close() {}
    send(raw: string) {
      const { command, id, tx_blob, ledger_index_min } = JSON.parse(raw)
      let result: any
      if (command === 'server_info')
        result = {
          info: { network_id: 1, validated_ledger: { seq: info, age: 1 }, complete_ledgers: '1-300' },
        }
      else if (command === 'account_info')
        result = {
          validated: true,
          ledger_index: info,
          account_data: { Account: p.account, Sequence: confirmed ? 6 : 5 },
        }
      else if (command === 'fee') result = { drops: { open_ledger_fee: '10' } }
      else if (command === 'submit') {
        blobs.push(tx_blob)
        assert.equal(decodeProfile(encrypted, session).vaultJob!.blob, tx_blob)
        return this.onerror()
      } else if (command === 'tx' && !confirmed)
        return this.onmessage({
          data: JSON.stringify({ id, type: 'response', status: 'error', error: 'txnNotFound' }),
        })
      else if (command === 'tx') result = row(decodeProfile(encrypted, session).vaultJob!)
      else if (command === 'account_tx') {
        assert.equal(ledger_index_min, 1)
        const record = row(decodeProfile(encrypted, session).vaultJob!)
        result = {
          account: p.account,
          validated: true,
          ledger_index_min: 1,
          ledger_index_max: info,
          transactions: [record, record],
        }
      } else throw Error('Unexpected command')
      this.onmessage({ data: JSON.stringify({ id, type: 'response', status: 'success', result }) })
    }
  } as any
  const active = () => true
  const record = ref(v.records[0])
  await assert.rejects(
    publishNote(p, v.id, record, rng, active, async () => {
      throw Error('save failed')
    })
  )
  assert.equal(blobs.length, 0)
  await publishNote(p, v.id, record, rng, active, async (next) => {
    encrypted = encodeProfile(next, session, await rng())
  })
  const resumed = decodeProfile(encrypted, session)
  assert.equal(blobs.length, 1)
  assert.equal((await reconcileNote(resumed, active)).status, 'pending')
  assert.equal(blobs.length, 1)
  await assert.rejects(reconcileNote(resumed, active, true))
  assert.deepEqual(blobs, [resumed.vaultJob!.blob, resumed.vaultJob!.blob])
  info = 113
  assert.equal((await reconcileNote(resumed, active, true)).status, 'expired')
  assert.equal(blobs.length, 2)
  confirmed = true
  const valid = await reconcileNote(resumed, active)
  assert.equal(valid.status, 'valid')
  assert.equal(valid.profile.vaultJob, undefined)
  const clean = { ...(await identify(words)), coverage: { low: 1, high: 112, origin: true, gap: false } }
  const found = await recoverNotes(clean, active)
  assert.equal(found.count, 1)
  assert.deepEqual(found.profile.coverage, clean.coverage)
  assert.equal(found.coverage.origin, true)
  assert.equal(found.profile.vaults![0].records.length, 1)
  const vault = found.profile.vaults![0]
  assert.equal(readVersions(clean, vault, await openVault(clean, vault, ''))[0].heads[0].body, note.body)
  assert.equal(blobs.length, 2)
})

test('a pending backup remains a parent through subsequent offline edits even before confirmation', async () => {
  const { p, v, id, key, words } = await setup()
  const one = ref(v.records[0])
  const job = await prepareNote(p, v.id, one, rng, 1, 100, '10')
  const queued = { ...p, vaultJob: job }
  const local = await append(queued, v, key, id, { ...note, title: 'Offline' }, [one], rng)
  const latest = await append(
    queued,
    local,
    key,
    id,
    { ...note, title: 'Edited' },
    [ref(local.records[1])],
    rng
  )
  const next = await prepareNote(putVault(p, latest), v.id, ref(latest.records[2]), rng, 2, 103, '10')
  const clean = await identify(words)
  const copy = integrate(
    integrate(clean, acceptNote(clean, row(next, 104), 110)!),
    acceptNote(clean, row(job), 110)!
  ).vaults![0]
  const book = readVersions(clean, copy, key)[0]
  assert.equal(book.versions.length, 2)
  assert.deepEqual(
    book.heads.map((x) => x.title),
    ['Edited']
  )
})

test('autosave resets the idle countdown and cancels it when the editor closes', async (t) => {
  const { draftWriter } = await import('../src/draft.ts')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const saved: string[] = []
  const writer = draftWriter<string>(
    async (value) => {
      saved.push(value)
    },
    () => {}
  )
  writer.write('x')
  t.mock.timers.tick(849)
  writer.write('xy')
  t.mock.timers.tick(849)
  assert.deepEqual(saved, [])
  t.mock.timers.tick(1)
  assert.deepEqual(saved, ['xy'])
  await writer.flush()
  writer.write('xyz')
  writer.dispose()
  t.mock.timers.tick(851)
  assert.deepEqual(saved, ['xy'])
})
