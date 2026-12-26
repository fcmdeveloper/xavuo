import { rotationCheck } from './rotation.mjs'
import { operate } from './epochs.mjs'
const input = globalThis.xavuoInput ?? document.querySelector?.('meta[name=mls]')?.content
async function run() {
  const bytes = Uint8Array.from(atob(input), (x) => x.charCodeAt(0))
  const result = await operate(JSON.parse(new TextDecoder().decode(bytes)))
  globalThis.xavuoResult = btoa(
    Array.from(new TextEncoder().encode(JSON.stringify(result)), (x) => String.fromCharCode(x)).join('')
  )
  document.title = 'mls-done'
}
if (!globalThis.crypto?.subtle) document.title = 'mls-unavailable'
else if (input)
  run().catch(() => {
    document.title = 'mls-failed'
  })
else
  rotationCheck().then(
    (result) => {
      document.title = result
    },
    () => {
      document.title = 'mls-failed'
    }
  )
