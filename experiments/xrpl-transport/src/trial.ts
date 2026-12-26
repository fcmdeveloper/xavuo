import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Wallet, type Client, type Payment } from 'xrpl'
import { checkArgs, status, withWriter } from './network.ts'
import { makePayment, memos, memoSize, validatedPayment } from './payment.ts'
import { recover } from './history.ts'

async function fund(client: Client, destination: string) {
  const res = await fetch('https://faucet.altnet.rippletest.net/accounts', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ destination }),
  })
  if (!res.ok) throw new Error('Faucet failed')
  await res.body?.cancel()
  for (let n = 0; n < 10; n++) {
    try {
      const { result } = await client.request({command: 'account_info', account: destination, ledger_index: 'validated'})
      if (result.validated && result.account_data.Account === destination) return result.account_data.Sequence
    } catch { /* Wait for account creation. Never repeat the funding request. */ }
    await delay(2000)
  }
  throw new Error('Unconfirmed account')
}

async function simulate(client: Client, tx: Payment) {
  for (const n of [1017, 1018, 1019, 1020]) {
    const bytes = randomBytes(n)
    try {
      const { result } = await client.request({
        command: 'simulate', tx_json: { ...tx, Memos: memos(bytes) }, binary: false,
      })
      const code = result.engine_result
      console.log({ bytes: n, serialized: memoSize(bytes), simulation: /^[a-zA-Z0-9_]{1,48}$/.test(code) ? code : 'unknown' })
    } catch {
      console.warn('Simulación no concluyente para', n)
    }
  }
}

let stage = 'argumentos'
try {
  checkArgs(process.argv.slice(2), true)
  stage = 'conexión'
  const hash = await withWriter(async client => {
    const sender = Wallet.generate()
    const to = Wallet.generate().classicAddress
    stage = 'faucet A'
    const seq = await fund(client, sender.classicAddress)
    stage = 'faucet B'
    await fund(client, to)
    stage = 'preparación'
    const data = randomBytes(64)
    const { result: { drops } } = await client.request({command: 'fee'})
    const sample = makePayment(sender.classicAddress, to, seq, (await status(client)).ledger, drops.open_ledger_fee, data)
    await simulate(client, sample)
    const latest = await status(client)
    const tx = makePayment(sender.classicAddress, to, seq, latest.ledger, drops.open_ledger_fee, data)
    const signed = sender.sign(tx)
    console.log({ hash: signed.hash, expiry: tx.LastLedgerSequence, bytes: signed.tx_blob.length / 2, memoBytes: memoSize(data) })
    stage = 'confirmación por hash'
    const start = performance.now()
    // Exactly one submission. A timeout is ambiguous, so only read by hash afterwards.
    try {
      await client.request({command: 'submit', tx_blob: signed.tx_blob})
    } catch { /* reconcile below */ }
    for (let i = 0; i < 16; i++) {
      await delay(2000)
      const response = await client.request({command: 'tx', transaction: signed.hash, api_version: 2}).catch(() => null)
      if (!response?.result.validated) continue
      const payment = validatedPayment(response.result, signed.hash)
      if (!payment || payment.from !== tx.Account || payment.to !== to || payment.fee !== tx.Fee ||
          payment.data !== tx.Memos![0].Memo.MemoData) throw new Error('Unexpected payment')
      console.log({ validated: true, ledger: payment.ledger, feeDrops: payment.fee, ms: Math.round(performance.now() - start) })
      return signed.hash
    }
    throw new Error('Unconfirmed')
  })
  stage = 'historial'
  await recover(hash)
} catch {
  console.error('Prueba interrumpida en', stage, '· Si hay hash, consultar con recover sin repetir trial.')
  process.exitCode = 1
}
