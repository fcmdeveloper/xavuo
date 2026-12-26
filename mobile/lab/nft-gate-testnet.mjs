// Standalone. Explicit approval required per invocation. No app keys or account arguments.
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { getNFTokenID } from 'xrpl'
import { decode, encode, encodeForSigning } from 'ripple-binary-codec'
import { deriveAddress, deriveKeypair, generateSeed, sign } from 'ripple-keypairs'
import { status, withWriter } from '../../experiments/xrpl-transport/src/network.ts'
import { fund } from '../../experiments/xrpl-transport/src/fund.ts'
import { gifts } from '../src/payments.ts'
import { hash } from '../src/transport.ts'
import { privateMode, selected } from '../src/realms.ts'
import { gateTrial } from './nft-gate.mjs'

if (process.argv.length !== 3 || process.argv[2] !== '--testnet-2-accounts-10-operations')
  throw Error('Explicit opt-in required')
const steps = ['mint', 'mint', 'offer', 'take', 'invite', 'accept', 'post', 'offer', 'take', 'remove']
const sent = new Set()
let validated = 0,
  fees = 0,
  stage = 'connect'
function check() {
  assert.ok(!privateMode && selected() === 'Testnet')
}
async function exercise(client) {
  check()
  await gateTrial(async (a, b, taxon) => {
    const profiles = [a, b]
    for (const p of profiles) {
      assert.ok(!p.mainnet && p.recovery === 'split')
      stage = 'faucet'
      await status(client)
      await fund(client, p.account)
    }
    const call = async (command, params) => {
      assert.ok(['account_nfts', 'account_objects'].includes(command))
      return (await client.request({ command, ...params })).result
    }
    async function context(p) {
      check()
      assert.ok(profiles.some((x) => x.account === p.account))
      const { ledger } = await status(client)
      const { result: r } = await client.request({
        command: 'account_info',
        account: p.account,
        ledger_index: ledger,
      })
      assert.ok(r.validated && r.ledger_index === ledger && r.account_data.Account === p.account)
      const fee = (await client.request({ command: 'fee' })).result.drops.open_ledger_fee
      assert.match(fee, /^(?:[1-9][0-9]?|100)$/)
      return { ledger, sequence: r.account_data.Sequence, fee }
    }
    async function submit(blob, step) {
      check()
      stage = step
      const tx = decode(blob),
        key = hash(blob)
      assert.ok(sent.size === validated && sent.size < 10 && steps[sent.size] === step && !sent.has(key))
      assert.ok(profiles.some((p) => p.account === tx.Account))
      assert.match(tx.Fee, /^(?:[1-9][0-9]?|100)$/)
      if (['invite', 'accept', 'post', 'remove'].includes(step)) {
        assert.equal(tx.TransactionType, 'Payment')
        const sender = step === 'accept' ? b : a
        assert.equal(tx.Account, sender.account)
        assert.equal(tx.Destination, sender === a ? b.account : a.account)
        assert.equal(tx.Amount, '1')
        assert.equal(tx.Memos.length, 1)
        const memo = tx.Memos[0].Memo.MemoData
        assert.ok(memo.length <= 2038 && memo.slice(102, 110) === '58563034')
      } else {
        assert.equal(
          tx.TransactionType,
          { mint: 'NFTokenMint', offer: 'NFTokenCreateOffer', take: 'NFTokenAcceptOffer' }[step]
        )
        if (step === 'offer') {
          assert.equal(tx.Amount, '0')
          assert.equal(tx.Destination, tx.Account === a.account ? b.account : a.account)
        }
      }
      await status(client)
      sent.add(key)
      // One submission only. A timeout can still mean success, so reconcile by hash.
      await client.request({ command: 'submit', tx_blob: blob }).catch(() => {})
      for (let i = 0; i < 25; i++) {
        await wait(1600)
        const row = await client
          .request({ command: 'tx', transaction: key, api_version: 2 })
          .then((r) => r.result)
          .catch(() => null)
        if (!row?.validated) continue
        assert.ok(row.hash === key && row.tx_json.Account === tx.Account && row.tx_json.Fee === tx.Fee)
        assert.equal(row.meta.TransactionResult, 'tesSUCCESS')
        fees += Number(tx.Fee)
        console.log(++validated, step, row.ledger_index, 'fee', tx.Fee)
        return row
      }
      throw Error('Unknown outcome')
    }
    async function nft(p, step, fields) {
      stage = step
      assert.equal(steps[sent.size], step)
      const { ledger, sequence, fee } = await context(p)
      const seed = Buffer.from(p.keys.transport, 'base64')
      try {
        const keys = deriveKeypair(generateSeed({ entropy: seed, algorithm: 'ed25519' }))
        assert.equal(deriveAddress(keys.publicKey), p.account)
        const tx = {
          ...fields,
          Account: p.account,
          Fee: fee,
          Sequence: sequence,
          LastLedgerSequence: ledger + 12,
          SigningPubKey: keys.publicKey,
        }
        return submit(encode({ ...tx, TxnSignature: sign(encodeForSigning(tx), keys.privateKey) }), step)
      } finally {
        seed.fill(0)
      }
    }
    return {
      call,
      context,
      async mint() {
        const row = await nft(a, 'mint', { TransactionType: 'NFTokenMint', NFTokenTaxon: taxon, Flags: 8 })
        const id = getNFTokenID(row.meta)
        assert.match(id, /^[A-F0-9]{64}$/)
        return id
      },
      async give(p, q, token) {
        const row = await nft(p, 'offer', {
          TransactionType: 'NFTokenCreateOffer',
          NFTokenID: token,
          Amount: '0',
          Destination: q.account,
          Flags: 1,
        })
        const offers = row.meta.AffectedNodes.map((x) => x.CreatedNode).filter(
          (x) => x?.LedgerEntryType === 'NFTokenOffer'
        )
        assert.equal(offers.length, 1)
        const { LedgerIndex } = offers[0]
        const valid = await gifts(call, p.account, row.ledger_index, q.account)
        assert.ok(valid.length === 1 && valid[0].token === token && valid[0].id === LedgerIndex)
        await nft(q, 'take', { TransactionType: 'NFTokenAcceptOffer', NFTokenSellOffer: LedgerIndex })
      },
      publish(pending, action) {
        return submit(pending.blob, action)
      },
      finish() {
        assert.equal(validated, 10)
        console.log('PASS Testnet NFT gate, total fees in drops', fees)
      },
    }
  })
}
try {
  await withWriter(exercise)
} catch (e) {
  const place = e.stack?.match(/nft-gate(?:-testnet)?\.mjs:\d+:\d+/)?.[0]
  console.error('Stopped', stage, place, 'submitted', sent.size, 'validated', validated)
  process.exitCode = 1
}
