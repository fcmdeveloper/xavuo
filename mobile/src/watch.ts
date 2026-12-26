import { selected, endpoints, verifiedHeight } from './realms.ts'
import type { Active } from './transport.ts'

export type InboxState = 'checking' | 'live' | 'catchingUp' | 'reconnecting' | 'storage'
type Delay = ReturnType<typeof setTimeout>
type Read = () => Promise<'idle' | 'again' | 'pending' | 'storage'>
// Subscriptions only wake the authenticated history reader. Never display or persist stream payloads.
export function watch(account: string, active: Active, read: Read, state: (s: InboxState) => void) {
  const network = selected(),
    nodes = endpoints(network)
  let stopped = false,
    reading = false,
    dirty = false,
    connected = false
  let next: Delay | undefined, deadline: Delay | undefined, reconnect: Delay | undefined
  let socket: WebSocket | undefined,
    attempts = 0,
    errors = 0
  const alive = () => !stopped && active() && selected() === network
  function wake(ms: number) {
    if (!alive()) return
    if (reading) {
      dirty = true
      return
    }
    clearTimeout(next)
    next = setTimeout(pull, ms)
  }
  async function pull() {
    if (!alive() || reading) return
    reading = true
    let delay = 45000
    try {
      const result = await read()
      if (!alive()) return
      errors = 0
      if (result === 'storage') {
        state('storage')
        delay = 60000
      } else {
        state(result === 'again' ? 'catchingUp' : connected ? 'live' : 'reconnecting')
        delay = result === 'again' ? 900 : result === 'pending' ? 4000 : connected ? 45000 : 15000
      }
    } catch {
      if (alive()) state('reconnecting')
      delay = Math.min(60000, 3000 * 2 ** Math.min(errors++, 5))
    } finally {
      reading = false
      wake(dirty ? 600 : delay)
      dirty = false
    }
  }
  function open() {
    if (!alive()) return
    let stage = 0
    const ws = new WebSocket(nodes[attempts % nodes.length])
    socket = ws
    function disconnect() {
      if (socket !== ws) return
      socket = undefined
      connected = false
      clearTimeout(deadline)
      ws.close()
      if (!alive()) return
      state('reconnecting')
      reconnect = setTimeout(open, Math.min(30000, 1500 * 2 ** Math.min(attempts++, 5)))
    }
    function request(command: 'server_info' | 'subscribe') {
      clearTimeout(deadline)
      deadline = setTimeout(disconnect, 10000)
      try {
        ws.send(
          JSON.stringify(
            command === 'server_info'
              ? { command, id: 1, api_version: 2 }
              : { command, id: 2, api_version: 2, accounts: [account] }
          )
        )
      } catch {
        disconnect()
      }
    }
    ws.onerror = ws.onclose = disconnect
    ws.onopen = () => {
      if (alive() && ws === socket) request('server_info')
    }
    ws.onmessage = (event) => {
      if (ws !== socket || !alive()) return
      try {
        if (typeof event.data !== 'string' || event.data.length > 1000000) throw Error()
        const data = JSON.parse(event.data)
        if (data.type === 'transaction') {
          if (stage === 2 && data.validated === true) wake(400)
          return
        }
        if (data.type !== 'response') return
        if (data.status !== 'success') throw Error()
        if (data.id === 1) {
          verifiedHeight(event.data, network)
          if (stage === 0) {
            stage = 1
            request('subscribe')
            return
          }
        } else if (data.id === 2 && stage === 1) {
          stage = 2
          attempts = 0
          connected = true
          wake(0)
        } else return
        clearTimeout(deadline)
        deadline = setTimeout(() => request('server_info'), 30000)
      } catch {
        disconnect()
      }
    }
  }
  state('checking')
  wake(1800)
  open()
  return () => {
    stopped = true
    clearTimeout(next)
    clearTimeout(deadline)
    clearTimeout(reconnect)
    const ws = socket
    socket = undefined
    ws?.close()
  }
}
