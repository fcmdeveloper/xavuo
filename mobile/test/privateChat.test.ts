import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { randomBytes } from 'node:crypto'
import { decode } from 'ripple-binary-codec'
import type { Profile } from '../src/core.ts'
// Load exactly the private policy module used by Metro. No sockets leave this test.
test('private builds require live consent for each direct payment and never submit other operations', async (t) => {
  const original = globalThis.WebSocket
  const blobs: string[] = [],
    commands: string[] = []
  let networkId = 0
  globalThis.WebSocket = class {
    readyState = 1
    onopen!: () => void
    onmessage!: (v: any) => void
    constructor(url: string) {
      assert.match(url, /^wss:\/\/s[12]\.ripple\.com\/$/)
      queueMicrotask(() => this.onopen())
    }
    close() {}
    send(raw: string) {
      const { command, id, account, tx_blob } = JSON.parse(raw)
      commands.push(command)
      if (command === 'submit') blobs.push(tx_blob)
      const result = {
        info: { network_id: networkId, validated_ledger: { seq: 300, age: 1 }, complete_ledgers: '1-300' },
        state: { validated_ledger: { seq: 300, reserve_base: 1000000, reserve_inc: 200000 } },
        validated: true,
        ledger_index: 300,
        account_data: { Account: account, OwnerCount: 0, Balance: '1000101', Sequence: 5 },
        drops: { open_ledger_fee: '10' },
        account_nfts: [],
        account,
      }
      this.onmessage({ data: JSON.stringify({ type: 'response', status: 'success', id, result }) })
    }
  } as any
  const hook = registerHooks({
    resolve(specifier, ctx, next) {
      return next(specifier === './privateMode.ts' ? './privateMode.enabled.ts' : specifier, ctx)
    },
  })
  t.after(() => {
    hook.deregister()
    globalThis.WebSocket = original
  })
  const { generate, identify } = await import('../src/core.ts')
  const { mine, pair, publicCode, parseCode } = await import('../src/envelope.ts')
  const { selectRuntime, privateMode, CancelledSpend } = await import('../src/realms.ts')
  const { network, send, merge } = await import('../src/transport.ts')
  const { watchNFTs } = await import('../src/nftWatch.ts')
  assert.equal(privateMode, true)
  t.after(() => selectRuntime())
  const rng = async () => randomBytes(48)
  const a = await identify(generate(await rng()), true),
    b = await identify(generate(await rng()), true)
  const peer = parseCode(publicCode(mine(b)), true)
  const sender = pair(a, peer),
    receiver = pair(b, parseCode(publicCode(mine(a)), true))
  const snapshots: Profile[] = []
  const active = () => true
  const deliver = () =>
    send(sender, peer, 'example', rng, active, async (p) => {
      assert.equal(blobs.length, 0)
      snapshots.push(p)
    })
  let prompts = 0
  selectRuntime(sender, async (spend) => {
    prompts++
    assert.deepEqual(spend, {
      account: a.account,
      destination: b.account,
      fee: '10',
      kind: 'text',
      text: 'example',
    })
    return false
  })
  networkId = 1
  await assert.rejects(deliver())
  assert.equal(prompts, 0)
  assert.deepEqual([...new Set(commands)], ['server_info'])
  networkId = 0
  const result = await watchNFTs({ network: 'Mainnet', address: b.account }, new AbortController().signal)
  assert.deepEqual(result.tokens, [])
  await assert.rejects(deliver(), CancelledSpend)
  assert.equal(prompts, 1)
  assert.equal(snapshots.length, 0)
  await assert.rejects(network(active, (call) => call('submit', { tx_blob: 'other' })))
  selectRuntime(sender, async () => {
    selectRuntime(receiver)
    return true
  })
  await assert.rejects(deliver(), CancelledSpend)
  assert.equal(blobs.length, 0)
  selectRuntime(sender, async () => {
    prompts++
    return true
  })
  await deliver()
  assert.equal(prompts, 2)
  assert.equal(blobs.length, 1)
  const pending = snapshots[0].pending!
  assert.equal(pending.blob, blobs[0])
  const tx = decode(pending.blob)
  assert.equal(tx.Destination, b.account)
  assert.equal(tx.Amount, '1')
  assert.equal(tx.Fee, '10')
  const row = {
    validated: true,
    hash: pending.hash,
    ledger_index: 301,
    tx_json: tx,
    meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '1' },
  }
  assert.equal(merge(receiver, [row], 301).letters![0].text, 'example')
  await assert.rejects(network(active, (call) => call('submit', { tx_blob: pending.blob })))
  assert.equal(blobs.length, 1)
})
