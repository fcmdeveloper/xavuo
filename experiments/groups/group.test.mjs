import test from 'node:test'
import assert from 'node:assert/strict'
import { processKeyPackage, createCommit, createApplicationMessage, getGroupMembers } from 'ts-mls'
import {
  setup,
  remove,
  read,
  applyRemoval,
  encodeMessage,
  post,
  snapshot,
  parse,
  participant,
} from './group.mjs'

test('joined peers read once, removal rotates keys and only remaining members can read the next epoch', async (t) => {
  const { context, a, b, c, sizes } = await setup()
  const before = await post(context, a, 'Synthetic pre-removal announcement')
  const first = await read(context, b, before.data)
  const guest = await read(context, c, before.data)
  assert.equal(guest.text, first.text)
  await assert.rejects(read(context, first.state, before.data))
  const change = await remove(context, before.state)
  const wire = encodeMessage(change.commit)
  const survivor = await applyRemoval(context, snapshot(first.state), wire)
  assert.equal(getGroupMembers(survivor).length, 2)
  assert.deepEqual(survivor.keySchedule.epochAuthenticator, change.newState.keySchedule.epochAuthenticator)
  assert.notDeepEqual(survivor.keySchedule.epochAuthenticator, guest.state.keySchedule.epochAuthenticator)
  const after = await post(context, change.newState, 'Synthetic post-removal announcement')
  assert.equal((await read(context, survivor, after.data)).text, 'Synthetic post-removal announcement')
  // Even with the published removal commit the former member cannot rejoin the new epoch.
  await assert.rejects(async () => {
    const removed = await applyRemoval(context, snapshot(guest.state), wire)
    await read(context, removed, after.data)
  })
  await assert.rejects(read(context, guest.state, after.data))
  await assert.rejects(read(context, survivor, before.data))
  t.diagnostic(JSON.stringify({ ...sizes, removal: wire.length, application: after.data.length }))
})
test('an unapproved key, unauthorized commit, forged announcement or corrupt frame cannot grant access', async () => {
  const { context, a, b, c } = await setup()
  const outsider = await participant(context)
  await assert.rejects(processKeyPackage({ context, state: a, keyPackage: outsider.publicPackage }))
  await assert.rejects(remove(context, b))
  const forbidden = await createCommit({
    context,
    state: snapshot(b),
    extraProposals: [{ proposalType: 3, remove: { removed: 2 } }],
  })
  await assert.rejects(applyRemoval(context, snapshot(a), encodeMessage(forbidden.commit)))
  const forged = await createApplicationMessage({
    context,
    state: snapshot(b),
    message: Buffer.from('["announcements","spoof"]'),
  })
  await assert.rejects(read(context, c, encodeMessage(forged.message)))
  const { data } = await post(context, a, 'Synthetic announcement')
  assert.throws(() => parse(Buffer.concat([data, Buffer.of(1)])))
  data[data.length - 1] ^= 1
  await assert.rejects(read(context, b, data))
})
test('concurrent commits based on one epoch cannot both advance the state', async () => {
  const { context, a, b } = await setup()
  const left = await remove(context, snapshot(a)),
    right = await remove(context, snapshot(a))
  const next = await applyRemoval(context, b, encodeMessage(left.commit))
  await assert.rejects(applyRemoval(context, next, encodeMessage(right.commit)))
  await assert.rejects(applyRemoval(context, next, encodeMessage(left.commit)))
  assert.deepEqual(next.keySchedule.epochAuthenticator, left.newState.keySchedule.epochAuthenticator)
})

test('a complete, reordered two-Memo Welcome joins the group, missing or corrupted fragments do not', async () => {
  const { split, assemble } = await import('../xrpl-transport/src/frames.ts')
  const { context, a, b, c } = await setup((wire) => {
    const parts = split(Buffer.from(wire))
    assert.equal(parts.length, 2)
    assert.ok(parts.every((x) => x.length <= 1019))
    assert.throws(() => assemble([parts[1]]))
    const damaged = Buffer.from(parts[1])
    damaged[damaged.length - 1] ^= 1
    assert.throws(() => assemble([parts[0], damaged]))
    return Uint8Array.from(assemble([parts[1], parts[0], parts[1]]))
  })
  const msg = await post(context, a, 'After fragmented welcome')
  for (const state of [b, c])
    assert.equal((await read(context, state, msg.data)).text, 'After fragmented welcome')
})

test('the on-device diagnostic verifies two epochs, removal and concurrent commits', async () => {
  const { rotationCheck } = await import('./rotation.mjs')
  assert.equal(await rotationCheck(), 'mls-ok')
})

test(
  'packaged mobile diagnostic executes offline and fails closed without WebCrypto',
  { timeout: 20000 },
  async () => {
    const { runInNewContext } = await import('node:vm')
    const { readFileSync } = await import('node:fs')
    const { createHash, webcrypto } = await import('node:crypto')
    await import('./build.mjs')
    const html = readFileSync(new URL('../../mobile/mls/dist/MLSCheck.html', import.meta.url), 'utf8')
    const code = html.match(/<script>([\s\S]+)<\/script>/)[1]
    const digest = createHash('sha256').update(code).digest('base64')
    assert.ok(
      html.includes(
        "default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; script-src 'sha256-" +
          digest +
          "'"
      )
    )
    function run(crypto, xavuoInput) {
      return new Promise((resolve) => {
        const document = {
          set title(status) {
            resolve(status)
          },
        }
        runInNewContext(code, {
          document,
          crypto,
          xavuoInput,
          TextEncoder,
          TextDecoder,
          Uint8Array,
          ArrayBuffer,
          DataView,
          Uint32Array,
          atob,
          btoa,
          structuredClone,
        })
      })
    }
    assert.equal(await run(undefined), 'mls-unavailable')
    assert.equal(await run(webcrypto), 'mls-ok')
    const request = (op) => Buffer.from(JSON.stringify({ op, me: 'fixture' })).toString('base64')
    assert.equal(await run(webcrypto, request('package')), 'mls-done')
    assert.equal(await run(webcrypto, request('join')), 'mls-failed')
  }
)
