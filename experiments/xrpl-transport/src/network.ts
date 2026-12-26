import { Client } from 'xrpl'

const hosts = [
  'wss://s.altnet.rippletest.net:51233',
  'wss://testnet.xrpl-labs.com',
  'wss://clio.altnet.rippletest.net:51233',
] as const

export function checkArgs(args: string[], write = false) {
  const expected = ['--network', 'testnet']
  if (write) expected.push('--send-one-drop')
  if (args.length !== expected.length || args.some((a, i) => a !== expected[i])) {
    throw new Error('Invalid arguments')
  }
}

export function checkNetwork(id: unknown) {
  if (id !== 1) throw new Error('Unverified Testnet')
}

export function covers(ranges: string, first: number, last: number) {
  if (!Number.isSafeInteger(first) || first < 1 || !Number.isSafeInteger(last) || last < first) return false
  return ranges.split(',').some(range => {
    if (!/^\d+(-\d+)?$/.test(range)) return false
    const [lo, hi = lo] = range.split('-').map(Number)
    return Number.isSafeInteger(lo) && Number.isSafeInteger(hi) && lo > 0 && lo <= first && last <= hi
  })
}

export async function status(client: Client) {
  const { result: { info } } = await client.request({ command: 'server_info' })
  checkNetwork(info.network_id)
  const ledger = info.validated_ledger
  if (!ledger || !Number.isSafeInteger(ledger.seq) || !Number.isFinite(ledger.age)
      || ledger.age < 0 || ledger.age > 45 || !covers(info.complete_ledgers, ledger.seq, ledger.seq)) {
    throw new Error('No current validated ledger')
  }
  return {
    network: info.network_id, version: info.build_version ?? ('clio_version' in info ? info.clio_version : undefined), ranges: info.complete_ledgers,
    ledger: ledger.seq, age: ledger.age, reserveXrp: ledger.reserve_base_xrp,
    incrementXrp: ledger.reserve_inc_xrp, baseFeeXrp: ledger.base_fee_xrp,
  }
}

export async function withNode<T>(index: number, task: (c: Client, info: Awaited<ReturnType<typeof status>>) => Promise<T>) {
  const url = hosts[index]
  if (!url) throw new Error('Unknown node')
  const client = new Client(url, { connectionTimeout: 20000, timeout: 15000 })
  try {
    await client.connect()
    return await task(client, await status(client))
  } finally {
    await client.disconnect().catch(() => {})
  }
}

// Once a task begins, a failure can mean an ambiguous submission. Never restart it.
export async function withWriter<T>(task: (client: Client) => Promise<T>) {
  let started = false
  for (const index of [0, 1]) {
    try {
      return await withNode(index, client => {
        started = true
        return task(client)
      })
    } catch (error) {
      if (started) throw error
      console.warn('Conexión inicial fallida en nodo', index)
    }
  }
  throw new Error('No Testnet writer')
}

export async function probe() {
  const results = await Promise.all(hosts.map(async (url, index) => {
    const start = performance.now()
    try {
      return await withNode(index, async (client, info) => {
        const { result } = await client.request({command: 'fee'})
        return { url, ...info, openFeeDrops: result.drops.open_ledger_fee, ms: Math.round(performance.now() - start) }
      })
    } catch {
      return { url, unavailable: true }
    }
  }))
  console.table(results)
  if (results.every(r => 'unavailable' in r)) throw new Error('No verified node')
}
