import { setTimeout as delay } from 'node:timers/promises'
import type { Client } from 'xrpl'

export async function fund(client: Client, destination: string) {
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
