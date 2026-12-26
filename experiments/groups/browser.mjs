import { rotationCheck } from './rotation.mjs'
if (!globalThis.crypto?.subtle) document.title = 'mls-unavailable'
else
  rotationCheck().then(
    (result) => {
      document.title = result
    },
    () => {
      document.title = 'mls-failed'
    }
  )
