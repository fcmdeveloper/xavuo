import { assemble } from '../../xrpl-transport/src/frames.ts'
import { estimate } from '../../xrpl-transport/src/model.ts'
import { checkArgs } from '../../xrpl-transport/src/network.ts'
import { createBackup, fingerprint, restoreIdentity } from './identity.ts'
import { seal } from './messages.ts'

try {
  checkArgs(process.argv.slice(2))
  const a = await restoreIdentity(createBackup())
  const { card } = await restoreIdentity(createBackup())
  const peer = { card, pin: fingerprint(card) }
  const rows = []
  for (const textBytes of [64, 256, 712, 713, 1934, 5000]) {
    const bytes = assemble(await seal(a, peer, 'x'.repeat(textBytes))).length
    rows.push({ textBytes, ...estimate(1000, 30, bytes, 10) })
  }
  console.table(rows)
} catch {
  console.error('Medición fallida. Se requiere --network testnet.')
  process.exitCode = 1
}
