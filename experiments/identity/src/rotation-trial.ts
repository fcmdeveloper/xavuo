import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fund } from '../../xrpl-transport/src/fund.ts'
import { checkArgs, status, withWriter } from '../../xrpl-transport/src/network.ts'
import { Outbox } from '../../xrpl-transport/src/outbox.ts'
import { buildPayment } from '../../xrpl-transport/src/payment.ts'
import { submit, reconcile } from '../../xrpl-transport/src/reconcile.ts'
import { createBackup, fingerprint, restoreIdentity, transportWallet } from './identity.ts'
import { seal } from './messages.ts'
import { advance, MessagingProfile } from './rotation.ts'

let stage = 'argumentos'
async function run(path: string, write: boolean) {
  stage = 'preparación'
  const a = createBackup()
  const b = createBackup()
  const sender = await restoreIdentity(a)
  const left = await transportWallet(a)
  const right = await transportWallet(b)
  const account = right.classicAddress
  const profile = await MessagingProfile.create(account, { card: sender.card, pin: fingerprint(sender.card) })
  const texts = [randomBytes(128).toString('hex'), randomBytes(356).toString('hex')]
  const payloads: Buffer[] = []
  let pinned = { card: (await profile.current()).card, epoch: 0 }
  for (const text of texts) {
    if (payloads.length) {
      const proof = await profile.rotate()
      pinned = await advance(pinned, proof, fingerprint((await profile.current()).card))
    }
    const frames = await seal(sender, { card: pinned.card, pin: fingerprint(pinned.card) }, text)
    if (frames.length !== 1 || frames[0].includes(text) || (await profile.receive(frames)).text !== text) throw new Error()
    payloads.push(frames[0])
  }
  const archive = await profile.archive(b)
  profile.lock()
  if (archive.length !== 1) throw new Error()
  const restored = await MessagingProfile.restore(b, account, archive, 1)
  for (const [i, frame] of payloads.entries()) {
    if ((await restored.history([frame])).text !== texts[i]) throw new Error()
  }
  restored.lock()
  payloads.push(archive[0])
  if (payloads.some(frame => frame.length > 1019)) throw new Error()
  console.log({ memoBytes: payloads.map(f => f.length), local: true })
  if (!write) return
  stage = 'conexión'
  const hashes: string[] = []
  const range = await withWriter(async client => {
    stage = 'faucet'
    const seq = await fund(client, left.classicAddress)
    const other = await fund(client, account)
    const start = (await status(client)).ledger
    let end = start
    for (let i = 0; i < 3; i++) {
      stage = 'cola ' + (i + 1)
      const wallet = i === 2 ? right : left
      const to = i === 2 ? left.classicAddress : account
      const { result: { drops } } = await client.request({ command: 'fee' })
      const { ledger } = await status(client)
      const tx = buildPayment(wallet.classicAddress, to, i === 2 ? other : seq + i, ledger,
        drops.open_ledger_fee, payloads[i])
      const signed = wallet.sign(tx)
      const id = randomBytes(16).toString('hex')
      const queue = new Outbox(path)
      try { queue.enqueue(id, signed, ledger) } finally { queue.close() }
      const resumed = new Outbox(path)
      try {
        const blob = resumed.claim(id, ledger)
        hashes.push(signed.hash)
        console.log({ hash: signed.hash, expiry: tx.LastLedgerSequence })
        stage = 'validación ' + (i + 1)
        await submit(client, blob)
        const receipt = await reconcile(client, tx, signed, false)
        const { result } = await client.request({ command: 'tx', transaction: signed.hash, api_version: 2 })
        end = receipt.ledger
        resumed.confirm(id, result, end)
        console.log({ ledger: end, fee: receipt.fee, attempts: resumed.get(id).attempts })
      } finally { resumed.close() }
    }
    return { start, end }
  })
  stage = 'restauración'
  const worker = fileURLToPath(new URL('./rebuild.ts', import.meta.url))
  const child = spawnSync(process.execPath, ['--experimental-strip-types', worker], {
    input: JSON.stringify({ backup: b, ...range }), encoding: 'utf8', timeout: 120000,
  })
  if (child.status !== 0) throw new Error()
  const result = JSON.parse(child.stdout)
  const checks = texts.map(text => createHash('sha256').update(text).digest('hex'))
  if (JSON.stringify(result.hashes) !== JSON.stringify(hashes) ||
      JSON.stringify(result.checks) !== JSON.stringify(checks)) throw new Error()
  console.log({ ...range, node: result.node, cleanRecovery: true, contacts: 1, messages: 2 })
}

try {
  const args = process.argv.slice(2)
  checkArgs(args.slice(0, 2))
  if (args.length !== 3 || !['--local', '--send-three'].includes(args[2])) throw new Error()
  const dir = mkdtempSync(join(tmpdir(), 'xavuo-rotation-'))
  try { await run(join(dir, 'queue.sqlite'), args[2] === '--send-three') }
  finally { rmSync(dir, { recursive: true, force: true }) }
} catch {
  console.error('Prueba interrumpida en', stage, '· Ante un hash, solo lectura. No repetir el lote.')
  process.exitCode = 1
}
