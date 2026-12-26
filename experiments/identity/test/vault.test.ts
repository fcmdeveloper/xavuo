import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { createBackup, fingerprint, restoreIdentity } from '../src/identity.ts'
import { seal } from '../src/messages.ts'
import { unlock } from '../src/vault.ts'
import { assemble, split } from '../../xrpl-transport/src/frames.ts'

function directory(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'xavuo-crypto-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('encrypted cache survives lock, protects profile, pins and history and remembers replay IDs', async t => {
  const dir = directory(t)
  const path = join(dir, 'profile.sqlite')
  const backup = createBackup()
  const name = 'private-profile-marker'
  const text = 'private-message-marker'
  const contact = await restoreIdentity(createBackup())
  const box = await unlock(path, backup, { name })
  const address = box.card.account
  const sender = contact.card.account
  const frames = await seal(contact, { card: box.card, pin: fingerprint(box.card) }, text)
  await assert.rejects(box.ingest(sender, address, frames), /Unknown/)
  await assert.rejects(box.trust(contact.card, fingerprint(box.card)), /changed/)
  await box.trust(contact.card, fingerprint(contact.card))
  await assert.rejects(box.trust(contact.card, fingerprint(contact.card)), /registered/)
  await box.ingest(sender, address, frames)
  const sent = await box.compose(sender, text)
  await box.ingest(address, sender, sent)
  box.lock()
  assert.throws(() => box.snapshot(), /Locked/)
  await assert.rejects(box.compose(sender, text), /Locked/)
  assert.equal(statSync(path).mode & 0o077, 0)
  for (const file of readdirSync(dir)) {
    const bytes = readFileSync(join(dir, file))
    for (const value of [name, text, address, sender, contact.card.signing, backup.mnemonic, backup.passphrase]) {
      assert.equal(bytes.includes(value), false)
    }
  }
  const restored = await unlock(path, backup)
  assert.ok(restored.snapshot().name === name && restored.snapshot().messages.every(m => m.text === text))
  assert.equal(restored.snapshot().messages.length, 2)
  await assert.rejects(restored.ingest(sender, address, split(assemble(frames))), /Duplicate/)
  t.mock.method(Date, 'now', () => Number.MAX_SAFE_INTEGER)
  assert.throws(() => restored.snapshot(), /Locked/)
  restored.lock()
})

test('no overwrite on wrong credentials, concurrent writes or damaged ciphertext', async t => {
  const path = join(directory(t), 'profile.sqlite')
  const backup = createBackup()
  const other = createBackup()
  const first = await unlock(path, backup, { name: 'profile' })
  await assert.rejects(unlock(path, other, { name: 'replacement' }), /EEXIST/)
  await assert.rejects(unlock(path, { ...backup, passphrase: other.passphrase }), /Cannot unlock/)
  await assert.rejects(unlock(path, { ...backup, mnemonic: other.mnemonic }), /Cannot unlock/)
  const stale = await unlock(path, backup)
  const { card } = await restoreIdentity(other)
  await first.trust(card, fingerprint(card))
  await assert.rejects(stale.trust(card, fingerprint(card)), /Concurrent/)
  first.lock()
  stale.lock()
  const db = new DatabaseSync(path)
  db.exec('UPDATE vault SET blob = substr(blob,1,length(blob)-4)')
  db.close()
  await assert.rejects(unlock(path, backup), /Cannot unlock/)
})
