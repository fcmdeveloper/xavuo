import { randomBytes } from 'node:crypto'
import { Wallet } from 'xrpl'
import { checkArgs, status, withWriter } from './network.ts'
import { fund } from './fund.ts'
import { split } from './frames.ts'
import { buildPayment, memoSize } from './payment.ts'
import { reconcile, submit } from './reconcile.ts'
import { restore } from './scan.ts'

let stage = 'argumentos'
try {
  const args = process.argv.slice(2)
  checkArgs(args.slice(0, -1))
  if (args.at(-1) !== '--send-bounded-batch') throw new Error('Missing opt-in')
  stage = 'conexión'
  const receipt = await withWriter(async client => {
    const sender = Wallet.generate()
    const to = Wallet.generate().classicAddress
    stage = 'faucet A'
    const sequence = await fund(client, sender.classicAddress)
    stage = 'faucet B'
    await fund(client, to)
    const frames = split(randomBytes(1934))
    const digest = frames[0].subarray(19, 51).toString('hex').toUpperCase()
    console.log({ digest })
    let anchor = ''
    for (const [i, data] of [...frames, randomBytes(1020)].entries()) {
      stage = 'preparación ' + i
      const { result: { drops } } = await client.request({command: 'fee'})
      const latest = await status(client)
      const tx = buildPayment(sender.classicAddress, to, sequence + i, latest.ledger, drops.open_ledger_fee, data)
      const signed = sender.sign(tx)
      if (i === 0) anchor = signed.hash
      console.log({ i, hash: signed.hash, expiry: tx.LastLedgerSequence, bytes: data.length, serialized: memoSize(data) })
      stage = 'confirmación ' + i
      const start = performance.now()
      const result = await submit(client, signed.tx_blob)
      // Ignore the first submit response for reconciliation, as if lost in transit.
      if (i > 0) console.log({ result })
      if (i === 2 && result === 'memoTooLarge') break
      const proof = await reconcile(client, tx, signed, i === 0)
      console.log({ ...proof, ms: Math.round(performance.now() - start) })
      if (i === 0 && !proof.retried) {
        // Deliberate duplicate control for this experiment only, after validation.
        await status(client)
        console.log({ replayAfterValidation: await submit(client, signed.tx_blob) })
      }
    }
    const { ledger: end } = await status(client)
    console.log({ anchor, end })
    return { anchor, end, digest }
  })
  stage = 'restauración'
  const report = await restore(receipt.anchor, receipt.end)
  if (report.digest !== receipt.digest || report.bytes !== 1934) throw new Error('Unexpected digest')
} catch {
  console.error('Prueba detenida en', stage, '· Verificar por hash sin volver a ejecutar el lote.')
  process.exitCode = 1
}
