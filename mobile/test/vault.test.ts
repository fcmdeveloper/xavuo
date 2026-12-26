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
  styleVault,
  randomId,
  noteStatus,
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
test('vault icons survive restart and encrypted export without changing note keys or XRPL frames', async () => {
  const password = 'example only 123'
  const { p, v, key } = await setup(password)
  const styled = styleVault(v, 43)
  assert.throws(() => styleVault(v, 6))
  assert.throws(() => styleVault(v, 50))
  assert.throws(() => styleVault(v, -1))
  assert.equal(styled.wrapped, v.wrapped)
  assert.deepEqual(styled.records, v.records)
  const session = { key: randomBytes(32), proof: 'fixture' }
  const current = decodeProfile(encodeProfile(putVault(p, styled), session, await rng()), session)
  const saved = current.vaults![0]
  assert.equal(saved.icon, 43)
  await assert.rejects(openVault(current, saved, ''))
  const restored = await openVault(current, saved, password)
  assert.deepEqual(readVersions(current, saved, restored), readVersions(p, v, key))
  const backup = exportText(await pack(current, saved, saved.records, rng, 'backup'))
  const fresh = importText({ ...current, vaults: [] }, backup)
  assert.equal(fresh.vaults![0].icon, 43)
  const changed = putVault(fresh, styleVault(saved, 0))
  assert.equal(importText(changed, backup).vaults![0].icon, 0)
  const frame = await pack(current, saved, saved.records, rng)
  assert.equal(frame.length, packedSize(v, v.records))
  assert.equal(unpack(current, frame).icon, undefined)
  assert.equal(integrate(current, unpack(current, frame)).vaults![0].icon, 43)
  key.fill(0)
  restored.fill(0)
})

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
  const book = readVersions(p, v, key)[0]
  assert.equal(noteStatus(book, v.id), 'noteLocal')
  assert.equal(noteStatus(book, v.id, first), 'pending')
  assert.equal(noteStatus(book, v.id, { ...first, vault: 'other' }), 'noteLocal')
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
  assert.equal(noteStatus(readVersions(p, backed, key)[0], v.id), 'noteOnChain')
  assert.equal(noteStatus(readVersions(p, draft, key)[0], v.id), 'noteOlder')
  const edited = readVersions(p, draft, key)[0]
  assert.equal(noteStatus({ ...edited, heads: edited.versions }, v.id), 'notePartial')
  assert.equal(noteStatus(edited, v.id, { ...first, record: edited.heads[0].id }), 'pending')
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

test('an encrypted export keeps local work and validation receipts on repeated import', async () => {
  const { p, v, key, id, words } = await setup()
  const record = ref(v.records[0])
  const job = await prepareNote(p, v.id, record, rng, 1, 100, '10')
  const confirmed = integrate(p, acceptNote(p, row(job), 110)!)
  const original = exportText(await pack(p, v, v.records, rng))
  const archived = await append(
    confirmed,
    confirmed.vaults![0],
    key,
    id,
    { ...note, archived: true },
    [record],
    rng
  )
  const latest = putVault(confirmed, archived)
  const profile = importText(importText(latest, original), original)
  const stored = profile.vaults![0]
  assert.equal(stored.records.length, 2)
  assert.equal(stored.records[0].hash, job.hash)
  assert.equal(stored.records[0].ledger, 102)
  const books = readVersions(profile, stored, key)
  assert.equal(filterNotes(books, '', 'all').length, 0)
  assert.equal(filterNotes(books, 'viaje', 'archived', 'Test').length, 1)
  const clean = await identify(words)
  const copy = importText(clean, original)
  assert.equal(copy.vaults![0].records[0].hash, undefined)
  assert.throws(() => importText(clean, original.slice(0, -8)))
  assert.equal(clean.vaults, undefined)
})

test('offline edits from two installations survive export, conflict resolution and replay', async () => {
  const { p, v, key, id, words } = await setup()
  const copy = exportText(await pack(p, v, v.records, rng))
  const other = importText(await identify(words), copy)
  const local = other.vaults![0]
  const bases = [ref(v.records[0])]
  const first = await append(p, v, key, id, { ...note, body: 'Edit A' }, bases, rng)
  const secondKey = await openVault(other, local, '')
  const second = await append(other, local, secondKey, id, { ...note, deleted: true }, bases, rng)
  const branch = exportText(await pack(other, second, second.records, rng))
  const joined = importText(putVault(p, first), branch)
  const combined = joined.vaults![0]
  const [book] = readVersions(joined, combined, key)
  assert.equal(book.heads.length, 2)
  assert.equal(book.versions.length, 3)
  const chosen = book.heads.find((x) => !x.deleted)!
  const resolved = await append(
    joined,
    combined,
    key,
    id,
    chosen,
    book.heads.map((x) => x.id),
    rng
  )
  const replay = importText(putVault(joined, resolved), branch)
  const session = { key: randomBytes(32), proof: 'local' }
  const reopened = decodeProfile(encodeProfile(replay, session, await rng()), session)
  const [after] = readVersions(reopened, reopened.vaults![0], secondKey)
  assert.equal(after.versions.length, 4)
  assert.equal(after.heads.length, 1)
  assert.equal(after.heads[0].body, 'Edit A')
  assert.equal(after.heads[0].deleted, false)
})

test('vaults with the same name stay isolated across migration, export and restore', async () => {
  const { p, v, key } = await setup()
  const old = { ...p, notes: [{ title: 'Legacy', body: 'Before vaults' }] }
  const another = await createVault(old, v.name, '', rng)
  const localKey = await openVault(old, another, '')
  const moved = await migrate(old, another, localKey, rng)
  const restored = importText(moved, exportText(await pack(p, v, v.records, rng)))
  assert.equal(restored.vaults!.length, 2)
  const [a, b] = restored.vaults!
  assert.notEqual(a.id, b.id)
  assert.throws(() => readVersions(restored, a, localKey))
  assert.throws(() => readVersions(restored, b, key))
  assert.equal(readVersions(restored, a, key)[0].heads[0].body, note.body)
  assert.equal(readVersions(restored, b, localKey)[0].heads[0].body, 'Before vaults')
  assert.equal(restored.notes.length, 0)
})

test('a near-limit encrypted profile reopens and exports its full version history', async (t) => {
  // Match the native storage cap. Measure the serialized profile, including the outer base64 envelope.
  const limit = 1024 * 1024
  const session = { key: randomBytes(32), proof: 'x'.repeat(160) }
  const words = generate(await rng())
  const p = await identify(words)
  for (const [fill, length] of [
    ['x', 100],
    ['x', 5000],
    ['界', 5000],
  ] as const) {
    let vault = await createVault(p, 'Bench', '', rng)
    const key = await openVault(p, vault, '')
    const id = await randomId(rng)
    let parents: string[] = []
    let last = ''
    const bodies: string[] = []
    let exceeded = false
    for (let i = 1; i <= 120; i++) {
      const body = String(i).padStart(length, fill)
      const content = { ...blankNote, title: 'Load', body }
      const next = await append(p, vault, key, id, content, parents, rng)
      const encoded = encodeProfile(putVault(p, next), session, await rng())
      if (Buffer.byteLength(encoded) > limit) {
        exceeded = true
        break
      }
      bodies.push(body)
      last = encoded
      parents = [ref(next.records.at(-1)!)]
      vault = next
    }
    key.fill(0)
    assert.ok(bodies.length > 0)
    assert.ok(!exceeded || Buffer.byteLength(last) > 0.95 * limit)
    if (length === 100) assert.equal(bodies.length, 120)
    const decoded = decodeProfile(last, session)
    const saved = decoded.vaults![0]
    const exported = exportText(await pack(decoded, saved, saved.records, rng))
    const clean = importText(await identify(words), exported)
    const restored = clean.vaults![0]
    const opened = await openVault(clean, restored, '')
    const books = readVersions(clean, restored, opened)
    opened.fill(0)
    assert.equal(books.length, 1)
    assert.deepEqual(
      books[0].heads.map((x) => x.body),
      bodies.slice(-1)
    )
    assert.deepEqual(books[0].versions.map((x) => x.body).sort(), bodies.sort())
    t.diagnostic(`${length} × ${fill}, ${bodies.length} revisions, ${Buffer.byteLength(last)} profile bytes`)
  }
  session.key.fill(0)
})

test('protected creation derives once and interoperates with the existing portable vault format', async () => {
  const { pbkdf2Sync } = await import('node:crypto')
  const { createOpenVault } = await import('../src/vault.ts')
  const derive = (value: string, salt: Uint8Array) => pbkdf2Sync(value, salt, 600000, 32, 'sha256')
  const vector = derive('XAVUO · 🌊', Buffer.from('XV05 compatibility check'))
  assert.equal(vector.toString('base64'), '7OoiDSmJVvuzEmzcoHEJzyaTMCc5PRGYOZR/a5UuSPY=')
  const password = randomBytes(18).toString('hex') + '·🌊'
  const p = await identity()
  const results: Uint8Array[] = []
  async function native(value: string, salt: Uint8Array) {
    const key = derive(value, salt)
    results.push(key)
    return key
  }
  const { vault, key } = await createOpenVault(p, 'Device', password, rng, native)
  assert.equal(results.length, 1)
  assert.ok(results[0].every((b) => b === 0))
  assert.equal(vault.protected, true)
  const saved = await append(p, vault, key, await randomId(rng), note, [], rng)
  key.fill(0)
  const portable = await openVault(p, saved, password)
  assert.equal(readVersions(p, saved, portable)[0].heads[0].body, note.body)
  portable.fill(0)
  const existing = await createVault(p, 'Old', password, rng)
  const reopened = await openVault(p, existing, password, native)
  assert.equal(reopened.length, 32)
  reopened.fill(0)
  await assert.rejects(openVault(p, saved, password + 'x', native))
  assert.ok(results.every((result) => result.every((b) => b === 0)))
})

test('a missing or failed native provider cannot silently create an unprotected vault', async () => {
  const { createOpenVault } = await import('../src/vault.ts')
  const p = await identity()
  const password = randomBytes(18).toString('hex')
  let calls = 0
  const unavailable = async (): Promise<Uint8Array> => {
    calls++
    throw Error('Unavailable')
  }
  await assert.rejects(createOpenVault(p, 'Private', password, rng, unavailable))
  await assert.rejects(createOpenVault(p, 'Private', password, rng, async () => new Uint8Array(0)))
  assert.equal(p.vaults, undefined)
  const { vault, key } = await createOpenVault(p, 'Local', '', rng, unavailable)
  assert.equal(calls, 1)
  assert.equal(vault.protected, false)
  assert.deepEqual(await openVault(p, vault, '', unavailable), key)
  key.fill(0)
})
