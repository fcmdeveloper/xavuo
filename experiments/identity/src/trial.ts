import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fund } from '../../xrpl-transport/src/fund.ts'
import { readWindow } from '../../xrpl-transport/src/history.ts'
import { checkArgs, status, withNode, withWriter } from '../../xrpl-transport/src/network.ts'
import { buildPayment, validatedPayment } from '../../xrpl-transport/src/payment.ts'
import { createBackup, fingerprint, restoreIdentity, transportWallet } from './identity.ts'
import { openMessage } from './messages.ts'
import { unlock } from './vault.ts'

let stage = 'argumentos'

async function run(directory: string) {
  stage = 'preparación local'
  const a = createBackup()
  const b = createBackup()
  const sender = await unlock(join(directory, 'a.sqlite'), a, { name: 'A' })
  const recipient = await unlock(join(directory, 'b.sqlite'), b, { name: 'B' })
  const alice = sender.card
  const bob = recipient.card
  const from = alice.account
  const to = bob.account
  const alicePin = fingerprint(alice)
  const bobPin = fingerprint(bob)
  const text = randomBytes(32).toString('hex')
  let frame: Buffer
  try {
    // In-process stand-in for two people comparing fingerprints offline.
    await sender.trust(bob, bobPin)
    await recipient.trust(alice, alicePin)
    const frames = await sender.compose(to, text)
    if (frames.length !== 1 || frames[0].length > 1019 || frames[0].includes(text)) throw new Error()
    frame = frames[0]
    const check = await openMessage(await restoreIdentity(b, bobPin), { card: alice, pin: alicePin }, { from, to }, frames)
    if (check.text !== text) throw new Error()
  } finally {
    sender.lock()
    recipient.lock()
  }

  stage = 'conexión Testnet'
  const { hash, fee, start, expiry } = await withWriter(async client => {
    stage = 'faucet A'
    const seq = await fund(client, from)
    stage = 'faucet B'
    await fund(client, to)
    stage = 'verificación de límites'
    const { result: { drops } } = await client.request({ command: 'fee' })
    const start = (await status(client)).ledger
    const fee = drops.open_ledger_fee
    const payment = buildPayment(from, to, seq, start, fee, frame)
    const transport = await transportWallet(a)
    if (transport.classicAddress !== from) throw new Error()
    const signed = transport.sign(payment)
    const expiry = payment.LastLedgerSequence!
    stage = 'envío único'
    console.log({ hash: signed.hash, expiry, memoBytes: frame.length })
    // Only one submit, including when the response is lost.
    try {
      await client.request({ command: 'submit', tx_blob: signed.tx_blob })
    } catch { /* Reconcile using read-only requests. */ }
    return { hash: signed.hash, fee, start, expiry }
  })

  function match(record: unknown) {
    const p = validatedPayment(record, hash, frame.length)
    if (p && p.from === from && p.to === to && p.fee === fee && p.ledger > start && p.ledger <= expiry &&
        Buffer.from(p.data, 'hex').equals(frame)) return p
  }

  stage = 'historial'
  for (let attempt = 0; attempt < 9; attempt++) {
    await delay(3000)
    const result = await withNode(attempt % 3, async (client, info) => {
      const { result: tx } = await client.request({ command: 'tx', transaction: hash, api_version: 2 })
      const payment = match(tx)
      if (!payment) return
      const { rows } = await readWindow(client, to, info.ranges, start, payment.ledger)
      const matches = rows.map(match).filter(p => p?.ledger === payment.ledger)
      if (matches.length !== 1 || !matches[0]) return
      return { ledger: payment.ledger, recovered: Buffer.from(matches[0].data, 'hex') }
    }).catch(() => undefined)
    if (!result) continue
    const { recovered, ledger } = result
    stage = 'recuperación'
    const reopened = await unlock(join(directory, 'b.sqlite'), b)
    try {
      await reopened.ingest(from, to, [recovered])
      if (reopened.snapshot().messages[0].text !== text) throw new Error()
    } finally {
      reopened.lock()
    }
    // Both histories must also be readable without either local database.
    for (const [backup, pin, card, contactPin] of [[a, alicePin, bob, bobPin], [b, bobPin, alice, alicePin]] as const) {
      const clean = await restoreIdentity(backup, pin)
      const message = await openMessage(clean, { card, pin: contactPin }, { from, to }, [recovered])
      if (message.text !== text) throw new Error()
    }
    console.log({ ledger, feeDrops: fee, validated: true, historyMatches: 1, reopened: true, cleanReaders: 2 })
    return
  }
  throw new Error()
}

try {
  checkArgs(process.argv.slice(2), true)
  const dir = mkdtempSync(join(tmpdir(), 'xavuo-testnet-'))
  try {
    await run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
} catch {
  console.error('Prueba interrumpida en', stage, '· Si apareció un hash, consultar su estado sin repetir el envío.')
  process.exitCode = 1
}
