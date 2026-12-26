export const delays = [1, 2, 5, 10, 15, 30, 0] as const
export type Delay = (typeof delays)[number]
export function delayFor(value: unknown): Delay {
  return delays.find((minutes) => minutes === value) ?? 5
}

// Timers only wake up at the previous deadline. Typing and scrolling do not
// recreate timers, and a network update cannot extend a session.
export function inactivity(minutes: Delay, lock: () => void, now = Date.now) {
  const duration = minutes * 60000
  let deadline = now() + duration
  let timer: ReturnType<typeof setTimeout> | undefined
  function check() {
    const remaining = deadline - now()
    if (remaining > 0) timer = setTimeout(check, remaining)
    else {
      timer = undefined
      lock()
    }
  }
  if (duration) timer = setTimeout(check, duration)
  return {
    touch() {
      if (timer === undefined) return
      if (now() >= deadline) {
        clearTimeout(timer)
        check()
        return
      }
      deadline = now() + duration
    },
    stop() {
      clearTimeout(timer)
      timer = undefined
    },
  }
}
