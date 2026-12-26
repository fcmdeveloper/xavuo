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

export type EntryMethod = 'create' | 'pin' | 'biometric'

// These timings start after authentication, once the app is visible again.
export function unlockTiming(method: EntryMethod, ios: boolean, reduced: boolean) {
  const quick = ios && method === 'biometric'
  const lead = reduced ? 0 : quick ? 40 : 220
  const visible = quick ? (reduced ? 150 : 600) : reduced ? 450 : 1550
  return { quick, lead, visible, caption: quick ? 80 : 460 }
}

// Keep the same static mark from cold launch through the inactive Face ID
// scene. Only the active, authenticated success view may start the animation.
export function unlockSurface(
  page: string,
  prompt: boolean,
  biometric: boolean,
  quick: boolean,
  visible: boolean
) {
  if (page === 'start') return 'mark'
  if (page === 'locked' && prompt) return biometric ? 'unlocking' : 'mark'
  if (page === 'success' && quick && !visible) return 'unlocking'
  return 'content'
}
