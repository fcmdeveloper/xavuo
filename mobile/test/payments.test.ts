import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { decode, encodeForSigning } from 'ripple-binary-codec'
import { verify } from 'ripple-keypairs'
import { identify, generate, type Profile } from '../src/core.ts'
import { amount, plan, gifts, PaymentError, receipt, canPay, type Intent } from '../src/payments.ts'
import { hash, reviewPayment, submitPayment } from '../src/transport.ts'
import { selectRuntime } from '../src/realms.ts'
import { InsufficientFunds, HighFee } from '../src/cost.ts'
const wallet = () => identify(generate(new Uint8Array(randomBytes(48))))
const a = await wallet(),
  b = await wallet(),
  issuer = (await wallet()).account
const token = '0008' + 'A'.repeat(60),
  offer = 'F'.repeat(64)
const pay: Intent = { kind: 'pay', to: b.account, tag: '0', value: '0.000001' }
function fixture() {
  const gift = {
    Owner: a.account,
    LedgerEntryType: 'NFTokenOffer',
    Flags: 1,
    NFTokenID: token,
    index: offer,
    Destination: b.account,
    Amount: '0',
  }
  const options = { flags: 0, fee: '10', balance: '3100000', live: true, limit: '3', rate: 1000000000, gift }
  async function call(command: string, { account }: any = {}) {
    const page = { validated: true, ledger_index: 300, account }
    switch (command) {
      case 'server_info':
        return { info: { network_id: 1, validated_ledger: { seq: 300, age: 2 }, complete_ledgers: '1-300' } }
      case 'server_state':
        return { state: { validated_ledger: { seq: 300, reserve_base: 1000000, reserve_inc: 200000 } } }
      case 'account_info':
        return account === b.account && !options.live
          ? null
          : {
              ...page,
              account_data: {
                Account: account,
                Sequence: 5,
                Balance: options.balance,
                Flags: account === b.account ? options.flags : 0,
                OwnerCount: 1,
                TransferRate: options.rate,
              },
            }
      case 'fee':
        return { drops: { open_ledger_fee: options.fee } }
      case 'account_nfts':
        return { ...page, account_nfts: [{ Issuer: issuer, NFTokenID: token }] }
      case 'account_lines':
        return {
          ...page,
          lines: [
            {
              account: issuer,
              currency: 'USD',
              balance: account === a.account ? '2.01' : '1e-1',
              limit: options.limit,
            },
          ],
        }
      case 'account_objects':
        return { ...page, account_objects: [gift] }
      default:
        throw Error(command)
    }
  }
  return { options, call }
}
test('Exact amounts, reserve, activation and required tag', async () => {
  const { options, call } = fixture()
  for (const bad of ['0', '+1', '0.0000001', '1e3', ' 3', '01', '1,000', '-0.2', '100000000001'])
    assert.throws(() => amount(bad))
  assert.equal(amount('1.001'), '1001000')
  assert.equal(amount('1.000000000000001', true), '1.000000000000001')
  assert.throws(() => amount('1.0000000000000001', true))
  options.flags = 0x20000
  await assert.rejects(plan(call, a, { ...pay, tag: '' }, 300), PaymentError)
  assert.equal((await plan(call, a, pay, 300)).tx.DestinationTag, 0)
  await assert.rejects(plan(call, a, { ...pay, tag: '4294967296' }, 300))
  options.live = false
  await assert.rejects(plan(call, a, pay, 300))
  assert.equal((await plan(call, a, { ...pay, value: '1' }, 300)).activation, true)
  await assert.rejects(plan(call, a, { ...pay, value: '1.9' }, 300), InsufficientFunds)
  options.fee = '101'
  await assert.rejects(plan(call, a, pay, 300), HighFee)
})
test('Issued amount requires a matching balance, issuer, limit and no transfer fee', async () => {
  const { options, call } = fixture()
  const input = { ...pay, value: '2.01', asset: { currency: 'USD', issuer } }
  const { tx } = await plan(call, a, input, 300)
  assert.deepEqual(tx.SendMax, tx.Amount)
  assert.equal(tx.Paths, undefined)
  assert.equal(tx.Flags, undefined)
  await assert.rejects(plan(call, a, { ...input, value: '2.02' }, 300))
  options.limit = '2.09'
  await assert.rejects(plan(call, a, input, 300))
  options.limit = '10'
  options.rate++
  await assert.rejects(plan(call, a, input, 300))
})
test('Only owner can cancel and only named recipient can accept a zero XRP sell offer', async () => {
  const { options, call } = fixture()
  const create = await plan(call, a, { kind: 'gift', to: b.account, token }, 300)
  assert.equal(create.tx.Amount, '0')
  assert.equal(create.tx.Destination, b.account)
  const accept = { kind: 'accept' as const, owner: a.account, offer }
  assert.equal((await plan(call, b, accept, 300)).tx.NFTokenSellOffer, offer)
  assert.deepEqual((await plan(call, a, { ...accept, kind: 'cancel' }, 300)).tx.NFTokenOffers, [offer])
  await assert.rejects(plan(call, b, { ...accept, kind: 'cancel' }, 300))
  options.gift.Amount = '1'
  await assert.rejects(plan(call, b, accept, 300))
  options.gift.Amount = '0'
  options.gift.Flags = 0
  assert.equal((await gifts(call, a.account, 300)).length, 0)
  options.gift.Flags = 1
  options.gift.Destination = issuer
  await assert.rejects(plan(call, b, accept, 300))
})
test('One authenticated signature per preview, durable pending hash, no retransmission on lost response', async (t) => {
  const { options, call } = fixture()
  const orig = globalThis.WebSocket
  const submissions: string[] = []
  globalThis.WebSocket = class {
    readyState = 1
    onopen!: () => void
    onmessage!: (event: any) => void
    onerror!: () => void
    constructor() {
      queueMicrotask(() => this.onopen())
    }
    close() {}
    async send(data: string) {
      const r = JSON.parse(data)
      if (r.command === 'submit') {
        submissions.push(r.tx_blob)
        this.onerror()
        return
      }
      const result = await call(r.command, r)
      this.onmessage({ data: JSON.stringify({ type: 'response', id: r.id, status: 'success', result }) })
    }
  } as any
  selectRuntime(a)
  t.after(() => {
    selectRuntime()
    globalThis.WebSocket = orig
  })
  const ok = () => true
  const quote = await reviewPayment(a, pay, ok)
  let stored: Profile | undefined
  const save = async (p: Profile) => {
    assert.equal(submissions.length, 0)
    stored = p
  }
  await assert.rejects(submitPayment(a, pay, quote, ok, async () => false, save))
  await assert.rejects(submitPayment(a, { ...pay, value: '1' }, quote, ok, async () => true, save))
  options.fee = '11'
  await assert.rejects(submitPayment(a, pay, quote, ok, async () => true, save))
  options.fee = '10'
  await assert.rejects(
    submitPayment(
      a,
      pay,
      quote,
      ok,
      async () => true,
      async () => {
        throw Error('disk')
      }
    )
  )
  assert.equal(submissions.length, 0)
  const job = await submitPayment(a, pay, quote, ok, async () => true, save)
  assert.equal(submissions.length, 1)
  assert.equal(hash(submissions[0]), job.hash)
  assert.throws(() => canPay(stored!))
  const tx = decode(submissions[0])
  assert.ok(verify(encodeForSigning(tx), tx.TxnSignature as string, tx.SigningPubKey as string))
  assert.equal(tx.Amount, '1')
  const { Amount, ...rest } = tx
  const row = {
    hash: job.hash,
    validated: true,
    ledger_index: 301,
    tx_json: { ...rest, DeliverMax: Amount },
    meta: { TransactionResult: 'tesSUCCESS' },
  }
  assert.equal(await receipt(async () => row, stored!, 1, 302, hash), 'valid')
  assert.equal(await receipt(async () => null, stored!, 301, 313, hash), 'pending')
  assert.equal(await receipt(async () => null, stored!, 1, 313, hash), 'expired')
  row.meta.TransactionResult = 'tecNO_LINE'
  assert.equal(await receipt(async () => row, stored!, 1, 302, hash), 'failed')
  assert.equal(submissions.length, 1)

  await t.test('a 24-word recovery signs the original payment account without chat keys', async () => {
    const words = generate(randomBytes(48))
    const full = await identify(words, false, 'split')
    const only = await identify({ mnemonic: words.mnemonic, passphrase: '' }, false, 'funds')
    selectRuntime(only)
    const q = await reviewPayment(only, pay, ok)
    await assert.rejects(submitPayment(only, pay, q, ok, async () => false, save))
    await submitPayment(
      only,
      pay,
      q,
      ok,
      async () => true,
      async (next) => {
        assert.ok(next.paymentJob)
        assert.equal(next.keys, undefined)
        assert.equal(submissions.length, 1)
      }
    )
    assert.equal(submissions.length, 2)
    const signed = decode(submissions[1])
    assert.equal(signed.Account, full.account)
    assert.ok(verify(encodeForSigning(signed), signed.TxnSignature as string, signed.SigningPubKey as string))
  })
})
