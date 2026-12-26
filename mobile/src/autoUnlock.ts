// One prompt on startup or after an actual background transition.
// Face ID itself can set the scene inactive. That must not rearm the prompt.
export function unlockGate() {
  let armed = true
  return {
    pending() {
      return armed
    },
    background() {
      armed = true
    },
    stop() {
      armed = false
    },
    take(active: boolean, locked: boolean, biometric: boolean, enteringPin: boolean) {
      if (enteringPin) armed = false
      if (!armed || !active || !locked || !biometric) return false
      armed = false
      return true
    },
  }
}
