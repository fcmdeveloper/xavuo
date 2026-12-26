import test from 'node:test'
import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { compactDecrypt, importJWK } from 'jose'
import { generate, identify } from '../src/core.ts'
import {
  snapshot,
  encryptFile,
  decryptFile,
  readBundle,
  restoreEntry,
  additions,
  combine,
  parseInvite,
  invite,
  sealTransfer,
  receiveTransfer,
  lifetime,
} from '../src/transfer.ts'
const entropy = async () => new Uint8Array(randomBytes(48))
const stretch = async (password: string, salt: Uint8Array) =>
  new Uint8Array(pbkdf2Sync(password, salt, 600000, 32, 'sha256'))
const words = generate(await entropy()),
  a = await identify(words),
  b = await identify(generate(await entropy()))
const pass = '🔐 Archivo de prueba 2026'
test('Encrypted export excludes credentials, messages remain sealed without the recovery keys', async () => {
  const raw = await snapshot(
    {
      ...a,
      notes: [{ title: 'secret title', body: 'secret body' }],
      alerts: { sound: true, background: true },
      quickSend: true,
      autoReadAfter: 123,
      readCandidates: ['1'.repeat(64)],
      realReadPermit: { wallet: 'Mainnet.' + a.account, after: 123, limit: 100 },
    },
    '1201',
    false,
    entropy
  )
  for (const value of [...Object.values(a.keys!), words.mnemonic, 'secret title'])
    assert.ok(!raw.includes(value))
  const file = await encryptFile(raw, pass, entropy, stretch)
  assert.ok(!file.includes(a.account))
  await assert.rejects(decryptFile(file, pass + 'z', stretch))
  await assert.rejects(decryptFile(file.slice(0, -5) + 'mm', pass, stretch))
  const {
    entries: [entry],
  } = await decryptFile(file, pass, stretch)
  await assert.rejects(restoreEntry(entry))
  await assert.rejects(restoreEntry(entry, generate(await entropy())))
  const result = await restoreEntry(entry, words)
  assert.equal(result.notes[0].body, 'secret body')
  assert.equal(result.quickSend, undefined)
  assert.equal(result.autoReadAfter, undefined)
  assert.equal(result.realReadPermit, undefined)
  assert.equal(result.readCandidates, undefined)
  assert.equal(result.alerts?.background, undefined)
})
test('Restore retains existing profiles, authenticates keys and never carries queued writes', async () => {
  const raw = await snapshot({ ...a, otherWallets: [b] }, '0011', true, entropy)
  const bundle = readBundle(raw)
  const fresh = additions(bundle, b)
  assert.equal(fresh.length, 1)
  const recovered = await restoreEntry(fresh[0])
  const merged = combine(b, [recovered], [])
  assert.equal(merged.account, b.account)
  assert.deepEqual(merged.otherWallets![0].keys, a.keys)
  assert.equal(additions(bundle, merged).length, 0)
  await assert.rejects(restoreEntry({ ...fresh[0], keys: b.keys }))
  await assert.rejects(
    snapshot({ ...a, publicJob: { sequence: 2, last: 300, hash: 'pending' } }, '0000', true, entropy)
  )
})
test('Local one-time QR is bound to the receiver and interoperable with JOSE', async () => {
  const raw = await snapshot(a, '0000', true, entropy)
  const session = await invite('192.168.1.101', 52000, entropy)
  const packet = await sealTransfer(raw, session.code, entropy)
  const key = await importJWK(
    {
      kty: 'OKP',
      crv: 'X25519',
      d: Buffer.from(session.secret).toString('base64url'),
      x: session.code.split('|').at(-1),
    },
    'ECDH-ES+A256KW'
  )
  assert.equal(Buffer.from((await compactDecrypt(packet, key)).plaintext).toString(), raw)
  assert.deepEqual(receiveTransfer(packet, session), readBundle(raw))
  assert.throws(() => receiveTransfer(packet, session))
  assert.throws(() => parseInvite(session.code, Date.now() + lifetime + 1000))
  for (const host of ['0.0.0.0', '127.0.0.1', '1.1.1.1', '192.168.1.700', 'host.local'])
    await assert.rejects(invite(host, 52111, entropy))
  const other = await invite('10.0.0.1', 52111, entropy)
  assert.throws(() => receiveTransfer(packet, other))
  assert.ok(!other.secret.some(Boolean))
})

test('Contacts, encrypted vault versions and epoch history survive but a live sender cannot be cloned', async () => {
  const { createOpenVault, openVault, append, readVersions, blankNote, randomId } = await import(
    '../src/vault.ts'
  )
  const { pair, mine } = await import('../src/envelope.ts')
  const paired = pair(a, { card: mine(b), pin: b.pin })
  const { vault, key } = await createOpenVault(a, 'Prueba', pass, entropy, stretch)
  const updated = await append(
    a,
    vault,
    key,
    await randomId(entropy),
    { ...blankNote, title: 'Rutas' },
    [],
    entropy
  )
  key.fill(0)
  const rooms = { space: { out: 'not-portable', history: { one: { key: 'wrapped', messages: {} } } } }
  const saved = { ...paired, vaults: [updated], rooms }
  const file = await encryptFile(await snapshot(saved, '1000', true, entropy), pass, entropy, stretch)
  const restored = await restoreEntry((await decryptFile(file, pass, stretch)).entries[0])
  const v = restored.vaults![0],
    opened = await openVault(restored, v, pass, stretch)
  assert.equal(readVersions(restored, v, opened)[0].heads[0].title, 'Rutas')
  opened.fill(0)
  assert.deepEqual(restored.peers, paired.peers)
  assert.deepEqual(restored.rooms?.space.history, rooms.space.history)
  assert.equal(restored.rooms?.space.out, undefined)
})
test('A damaged packet consumes its ephemeral session and cannot be retried', async () => {
  const raw = await snapshot(a, '0100', false, entropy)
  const receiver = await invite('172.16.0.8', 49871, entropy)
  const packet = await sealTransfer(raw, receiver.code, entropy)
  const parts = packet.split('.')
  parts[3] = (parts[3][0] === 'A' ? 'B' : 'A') + parts[3].slice(1)
  assert.throws(() => receiveTransfer(parts.join('.'), receiver))
  assert.throws(() => receiveTransfer(packet, receiver))
})
