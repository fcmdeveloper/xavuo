import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Wallet } from 'xrpl'
import { checkArgs, status, withWriter, withNode } from './network.ts'
import { subscribe, resume, catchUp } from './reconnect.ts'
import { makePayment } from './payment.ts'
import { fund } from './fund.ts'
import { Outbox } from './outbox.ts'

function directory(id: string) {
  if (!/^[a-f0-9]{32}$/.test(id)) throw new Error('Invalid run')
  return '.local/' + id
}

async function sendAndStop(id: string) {
  mkdirSync('.local', { recursive: true, mode: 0o700 })
  mkdirSync(directory(id), { mode: 0o700 })
  await withWriter(async client => {
    const wallet = Wallet.generate()
    const recipient = Wallet.generate().classicAddress
    const seq = await fund(client, wallet.classicAddress)
    await fund(client, recipient)
    await subscribe(client, recipient)
    const { result: { drops } } = await client.request({ command: 'fee' })
    const { ledger } = await status(client)
    const payment = makePayment(wallet.classicAddress, recipient, seq, ledger, drops.open_ledger_fee, randomBytes(64))
    const signed = wallet.sign(payment)
    const box = new Outbox(directory(id) + '/queue.sqlite')
    box.enqueue(id, signed, ledger)
    const blob = box.claim(id, ledger)
    console.log({ hash: signed.hash, cursor: ledger, expiry: payment.LastLedgerSequence, fee: payment.Fee })
    // Deliberately discard the response. Only this disposable worker is killed.
    try { await client.request({ command: 'submit', tx_blob: blob }) }
    finally { process.kill(process.pid, 'SIGKILL') }
  })
}

async function readOnly(id: string, audit = false) {
  const box = new Outbox(directory(id) + '/queue.sqlite')
  try {
    const item = box.get(id)
    console.log({ id, hash: item.hash, before: item.state, cursor: item.cursor })
    if (audit) {
      const reports = await Promise.all([0, 1, 2].map(node => withNode(node, (client, info) =>
        catchUp(client, box, id, info.ranges, info.ledger, true))))
      console.table(reports)
    } else console.log(await resume(box, id))
  } finally {
    box.close()
  }
}

try {
  const args = process.argv.slice(2)
  checkArgs(args.slice(0, 2))
  if (args.length === 3 && args[2] === '--send-and-crash') {
    const id = randomBytes(16).toString('hex')
    console.log({ id })
    const child = spawnSync(process.execPath, ['--experimental-strip-types', fileURLToPath(import.meta.url),
      '--network', 'testnet', '--send-and-crash', '--worker', id], { stdio: 'inherit' })
    if (child.signal !== 'SIGKILL') throw new Error('Worker failure')
    await readOnly(id)
  } else if (args.length === 5 && args[2] === '--send-and-crash' && args[3] === '--worker') {
    await sendAndStop(args[4])
  } else if (args.length === 4 && ['--resume', '--audit'].includes(args[2])) {
    await readOnly(args[3], args[2] === '--audit')
  } else throw new Error('Invalid arguments')
} catch {
  console.error('Prueba incompleta. Con un ID existente, usar solo --resume ID. No repetir el envío.')
  process.exitCode = 1
}
