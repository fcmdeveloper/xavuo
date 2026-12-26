import { setTimeout as delay } from 'node:timers/promises'
import { checkArgs, covers, withNode } from './network.ts'
import { nextClose } from './reconnect.ts'

try {
  checkArgs(process.argv.slice(2))
  const first = await withNode(0, async client => {
    await client.request({ command: 'subscribe', streams: ['ledger'] })
    const index = await nextClose(client)
    const { result } = await client.request({ command: 'ledger', ledger_index: index, api_version: 2 })
    if (!result.validated || result.ledger_index !== index || !result.ledger_hash) throw new Error()
    return { index, hash: result.ledger_hash }
  })
  // The first socket is now closed. Leave time for ledgers to close without a listener.
  await delay(9000)
  const result = await withNode(1, async client => {
    await client.request({ command: 'subscribe', streams: ['ledger'] })
    const end = await nextClose(client)
    const { result: { info } } = await client.request({ command: 'server_info' })
    if (info.network_id !== 1 || !covers(info.complete_ledgers, first.index, end) ||
        end - first.index < 2 || end - first.index > 12) throw new Error()
    let prev = first.hash
    for (let i = first.index + 1; i <= end; i++) {
      const { result } = await client.request({ command: 'ledger', ledger_index: i, api_version: 2 })
      if (!result.validated || result.ledger_index !== i || result.ledger.parent_hash !== prev ||
          !result.ledger_hash) throw new Error()
      prev = result.ledger_hash
    }
    return { first: first.index, end, missed: end - first.index - 1, verifiedLinks: end - first.index }
  })
  console.log(result)
} catch {
  console.error('No se pudo verificar la continuidad de los ledgers de Testnet.')
  process.exitCode = 1
}
